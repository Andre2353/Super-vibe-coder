import manifestJson from '../../data/sprites-manifest.json';
import type { FighterSpriteEntry, SpritesManifest } from '../../types/manifest';
import { computeProceduralPose } from '../effects/AnimationController';
import type { PlayerRuntime, Vector2 } from '../types';

const manifest = manifestJson as SpritesManifest;

/**
 * Loads fighter spritesheets once from `sprites-manifest.json` and renders
 * pixel-crisp posed keyframes (`imageSmoothingEnabled = false`) aligned to feet anchors.
 */
export class SpriteRenderer {
  private readonly entries = new Map<string, FighterSpriteEntry>();
  private readonly images = new Map<string, HTMLImageElement>();
  private readonly tintCanvas: HTMLCanvasElement | null;
  private readonly tintCtx: CanvasRenderingContext2D | null;

  constructor() {
    for (const entry of manifest.fighters) {
      this.entries.set(entry.id, entry);
    }

    if (typeof document !== 'undefined') {
      this.tintCanvas = document.createElement('canvas');
      this.tintCanvas.width = manifest.frameWidth;
      this.tintCanvas.height = manifest.frameHeight;
      this.tintCtx = this.tintCanvas.getContext('2d');
      if (this.tintCtx) {
        this.tintCtx.imageSmoothingEnabled = false;
      }
    } else {
      this.tintCanvas = null;
      this.tintCtx = null;
    }
  }

  public preloadFighters(characterIds: readonly string[]): void {
    if (typeof Image === 'undefined') {
      return;
    }
    for (const id of characterIds) {
      this.ensureImageLoaded(id);
    }
  }

  public renderPlayer(
    ctx: CanvasRenderingContext2D,
    player: PlayerRuntime,
    interpolatedFeet: Vector2,
    worldTick: number,
    inHitstop: boolean
  ): void {
    if (player.currentAction === 'ko') {
      return;
    }

    const entry = this.entries.get(player.characterId);
    const img = this.ensureImageLoaded(player.characterId);
    const pose = computeProceduralPose(player, worldTick, inHitstop);

    // Draw subtle ground shadow when near a platform
    ctx.save();
    ctx.globalAlpha = player.physics.grounded ? 0.36 : 0.16;
    ctx.fillStyle = '#07060b';
    ctx.fillRect(
      Math.round(interpolatedFeet.x - 20),
      Math.round(interpolatedFeet.y - 3),
      40,
      6
    );
    ctx.restore();

    if (!entry || !img || !img.complete || img.naturalWidth === 0) {
      // Fallback silhouette while image finishes initial decode
      ctx.save();
      ctx.globalAlpha = pose.alpha;
      ctx.fillStyle = player.profile.accentColor;
      const hb = player.profile.hurtbox;
      ctx.fillRect(
        Math.round(interpolatedFeet.x - hb.width * 0.5),
        Math.round(interpolatedFeet.y - hb.height),
        hb.width,
        hb.height
      );
      ctx.restore();
      this.renderPlayerBadge(ctx, player, interpolatedFeet);
      return;
    }

    const stateFrame = entry.states[player.animationState] ?? entry.states.IDLE;
    const drawW = entry.frameWidth * player.profile.spriteScale;
    const drawH = entry.frameHeight * player.profile.spriteScale;
    const anchorPxX = drawW * entry.anchor.x;
    const anchorPxY = drawH * entry.anchor.y;

    const activeFacing = player.combat.activeAttack
      ? player.combat.activeAttack.facing
      : player.physics.facing;

    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.globalAlpha = pose.alpha;
    ctx.translate(
      Math.round(interpolatedFeet.x + pose.offsetX),
      Math.round(interpolatedFeet.y + pose.offsetY)
    );
    ctx.rotate(pose.rotationRad);
    ctx.scale(activeFacing * pose.scaleX, pose.scaleY);

    if (pose.whiteFlash && this.tintCanvas && this.tintCtx) {
      this.tintCanvas.width = stateFrame.width;
      this.tintCanvas.height = stateFrame.height;
      this.tintCtx.imageSmoothingEnabled = false;
      this.tintCtx.globalCompositeOperation = 'source-over';
      this.tintCtx.clearRect(0, 0, stateFrame.width, stateFrame.height);
      this.tintCtx.drawImage(
        img,
        stateFrame.x,
        stateFrame.y,
        stateFrame.width,
        stateFrame.height,
        0,
        0,
        stateFrame.width,
        stateFrame.height
      );
      this.tintCtx.globalCompositeOperation = 'source-atop';
      this.tintCtx.fillStyle = 'rgba(255, 255, 255, 0.82)';
      this.tintCtx.fillRect(0, 0, stateFrame.width, stateFrame.height);

      ctx.drawImage(
        this.tintCanvas,
        0,
        0,
        stateFrame.width,
        stateFrame.height,
        -anchorPxX,
        -anchorPxY,
        drawW,
        drawH
      );
    } else {
      ctx.drawImage(
        img,
        stateFrame.x,
        stateFrame.y,
        stateFrame.width,
        stateFrame.height,
        -anchorPxX,
        -anchorPxY,
        drawW,
        drawH
      );
    }

    ctx.restore();
    this.renderPlayerBadge(ctx, player, interpolatedFeet);
  }

  private renderPlayerBadge(
    ctx: CanvasRenderingContext2D,
    player: PlayerRuntime,
    feet: Vector2
  ): void {
    const markerY = feet.y - player.profile.hurtbox.height - 22;
    const badgeColor = player.id === 1 ? '#44d6e8' : '#de4538';

    ctx.save();
    ctx.fillStyle = 'rgba(11, 10, 14, 0.82)';
    ctx.fillRect(Math.round(feet.x - 14), Math.round(markerY - 11), 28, 14);
    ctx.strokeStyle = badgeColor;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(Math.round(feet.x - 14), Math.round(markerY - 11), 28, 14);

    ctx.fillStyle = badgeColor;
    ctx.font = 'bold 10px Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.fillText(`P${player.id}`, Math.round(feet.x), Math.round(markerY - 1));
    ctx.restore();
  }

  private ensureImageLoaded(characterId: string): HTMLImageElement | null {
    const existing = this.images.get(characterId);
    if (existing) {
      return existing;
    }
    if (typeof Image === 'undefined') {
      return null;
    }
    const entry = this.entries.get(characterId);
    if (!entry) {
      return null;
    }
    const img = new Image();
    img.decoding = 'async';
    img.src = entry.spritesheet;
    this.images.set(characterId, img);
    return img;
  }
}
