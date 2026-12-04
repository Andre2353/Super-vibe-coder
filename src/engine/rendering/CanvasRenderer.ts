import type { World } from '../core/World';
import type { ParticleSystem } from '../effects/ParticleSystem';
import { getRespawnPlatformForPlayer } from '../physics/PlatformSystem';
import {
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  type ArenaDefinition,
  type PlatformDefinition,
  type Vector2,
} from '../types';
import type { Camera } from './Camera';
import type { DebugRenderer } from './DebugRenderer';
import type { SpriteRenderer } from './SpriteRenderer';

/**
 * Renders both procedural Dark Fantasy pixel-art arenas (Bastilha Flutuante &
 * Ponte do Abismo), multi-layer parallax backdrops, platforms, particles,
 * interpolated characters, and optional F3 debug overlays.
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
    this.renderParallaxSkyAndSilhouettes(ctx, world.arena, camera, world.tick);

    // 2. World-space arena architecture, platforms, particles & fighters
    camera.applyTransform(ctx);
    this.renderWorldBackdropProps(ctx, world.arena, world.tick);
    particles.renderLayer(ctx, 'bg');

    for (const plat of world.arena.platforms) {
      this.renderPlatform(ctx, world.arena, plat);
    }

    for (const player of world.players) {
      const respawnPlat = getRespawnPlatformForPlayer(player);
      if (respawnPlat) {
        this.renderRespawnPlatform(ctx, respawnPlat, world.tick, player.profile.accentColor);
      }
    }

    const inHitstop = world.hitstopTicksRemaining > 0;
    spriteRenderer.renderPlayer(ctx, world.players[0], p1Feet, world.tick, inHitstop);
    spriteRenderer.renderPlayer(ctx, world.players[1], p2Feet, world.tick, inHitstop);

    particles.renderLayer(ctx, 'fg');

    if (debugEnabled) {
      debugRenderer.renderWorldDebug(ctx, world);
      debugRenderer.renderScreenTelemetry(ctx, world, camera, fps);
    }
  }

  private renderParallaxSkyAndSilhouettes(
    ctx: CanvasRenderingContext2D,
    arena: ArenaDefinition,
    camera: Camera,
    tick: number
  ): void {
    const w = CANVAS_WIDTH;
    const h = CANVAS_HEIGHT;
    const pal = arena.palette;

    // Banded pixel-art sky gradient (8 discrete bands, avoiding smooth modern blur)
    const bands = 8;
    for (let i = 0; i < bands; i++) {
      const ratio = i / (bands - 1);
      ctx.fillStyle = blendHex(pal.skyTop, pal.skyBottom, ratio);
      const y0 = Math.floor((i * h) / bands);
      const y1 = Math.ceil(((i + 1) * h) / bands);
      ctx.fillRect(0, y0, w, y1 - y0);
    }

    // Horizon arcane/abyssal glow band
    ctx.fillStyle = pal.horizonGlow;
    ctx.globalAlpha = 0.28;
    ctx.fillRect(0, Math.floor(h * 0.62), w, Math.floor(h * 0.38));
    ctx.globalAlpha = 1;

    // Crimson/Arcane Pixel Moon
    const moonParallaxX = Math.round(w * 0.72 - (camera.x - 800) * 0.06);
    const moonParallaxY = Math.round(135 - (camera.y - 500) * 0.04);
    ctx.fillStyle = arena.id === 'bastilha_flutuante' ? '#e8c776' : '#de4538';
    ctx.globalAlpha = 0.22;
    ctx.fillRect(moonParallaxX - 58, moonParallaxY - 58, 116, 116);
    ctx.globalAlpha = 0.85;
    ctx.fillRect(moonParallaxX - 42, moonParallaxY - 42, 84, 84);
    ctx.globalAlpha = 1;

    // Far parallax gothic spires / floating monoliths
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
    } else {
      // Ponte do Abismo jagged chasm pillars
      const pillars = [40, 210, 420, 650, 910, 1110, 1240];
      pillars.forEach((bx, idx) => {
        const px = bx + farShiftX;
        const pw = 66 + (idx % 2) * 28;
        const topY = 230 + (idx % 3) * 40;
        ctx.fillRect(px, topY, pw, h - topY);
        ctx.fillRect(px + 12, topY - 26, pw - 24, 26);
      });
    }

    // Mid parallax battlements / ruined arches
    const midShiftX = Math.round(-(camera.x - 800) * 0.28);
    ctx.fillStyle = pal.midArchitecture;
    for (let i = -1; i < 8; i++) {
      const ax = i * 210 + midShiftX;
      ctx.fillRect(ax, h - 220, 44, 220);
      ctx.fillRect(ax + 44, h - 190, 166, 32);
    }
  }

  private renderWorldBackdropProps(
    ctx: CanvasRenderingContext2D,
    arena: ArenaDefinition,
    tick: number
  ): void {
    const pal = arena.palette;
    if (arena.id === 'bastilha_flutuante') {
      // Under-island tapered floating stone foundation + glowing rune core
      ctx.fillStyle = pal.stoneShadow;
      ctx.fillRect(430, 688, 740, 56);
      ctx.fillRect(520, 744, 560, 52);
      ctx.fillRect(650, 796, 300, 48);
      ctx.fillRect(745, 844, 110, 40);

      // Background ruined battlements on main keep without obscuring fighters
      ctx.fillStyle = pal.midArchitecture;
      ctx.fillRect(405, 548, 56, 72);
      ctx.fillRect(1139, 548, 56, 72);
      for (let c = 0; c < 3; c++) {
        ctx.fillRect(405 + c * 20, 536, 14, 12);
        ctx.fillRect(1139 + c * 20, 536, 14, 12);
      }

      // Pulsing arcane crystal beneath center keep
      const pulse = 0.65 + Math.sin(tick * 0.08) * 0.25;
      ctx.globalAlpha = pulse;
      ctx.fillStyle = pal.runeAccent;
      ctx.fillRect(784, 712, 32, 32);
      ctx.globalAlpha = 1;
    } else {
      // Ponte do Abismo monumental stone bridge arches & abyssal glow below
      ctx.fillStyle = pal.stoneShadow;
      const archXs = [360, 580, 800, 1020, 1200];
      for (const ax of archXs) {
        ctx.fillRect(ax, 706, 58, 280);
      }
      ctx.fillStyle = pal.midArchitecture;
      ctx.fillRect(340, 706, 920, 26);

      // Decorative iron braziers at bridge ends
      const flicker = (tick >> 2) % 2 === 0 ? '#ff9b42' : '#de4538';
      for (const bx of [366, 1218]) {
        ctx.fillStyle = pal.stonePrimary;
        ctx.fillRect(bx, 594, 18, 36);
        ctx.fillStyle = flicker;
        ctx.fillRect(bx + 2, 578, 14, 16);
      }
    }
  }

  private renderPlatform(
    ctx: CanvasRenderingContext2D,
    arena: ArenaDefinition,
    plat: PlatformDefinition
  ): void {
    const pal = arena.palette;

    if (plat.kind === 'solid') {
      // Main solid masonry block
      ctx.fillStyle = pal.stonePrimary;
      ctx.fillRect(plat.x, plat.y, plat.width, plat.height);

      // Crisp top bevel & grass/slate cap
      ctx.fillStyle = pal.stoneHighlight;
      ctx.fillRect(plat.x, plat.y, plat.width, 8);

      // Bottom deep shadow
      ctx.fillStyle = pal.stoneShadow;
      ctx.fillRect(plat.x, plat.y + plat.height - 12, plat.width, 12);

      // Masonry brick seams & rune inlays
      ctx.fillStyle = pal.stoneShadow;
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
      // Semisolid floating rune-slab platform (distinct visual silhouette for pass-through clarity)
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

  private renderRespawnPlatform(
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

function blendHex(hexA: string, hexB: string, t: number): string {
  const a = parseInt(hexA.slice(1), 16);
  const b = parseInt(hexB.slice(1), 16);
  const r = Math.round(((a >> 16) & 255) * (1 - t) + ((b >> 16) & 255) * t);
  const g = Math.round(((a >> 8) & 255) * (1 - t) + ((b >> 8) & 255) * t);
  const bl = Math.round((a & 255) * (1 - t) + (b & 255) * t);
  return `rgb(${r}, ${g}, ${bl})`;
}
