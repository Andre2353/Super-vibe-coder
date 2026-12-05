import manifestJson from '../../data/sprites-manifest.json';
import type { FighterSpriteEntry, SpritesManifest } from '../../types/manifest';
import { computeProceduralPose } from '../effects/AnimationController';
import type { PlayerRuntime, Vector2 } from '../types';
import { drawBitmapPixelText } from './PixelArtAtlas';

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
    inHitstop: boolean,
    isDuplicateCharacter = false
  ): void {
    if (player.currentAction === 'ko' || player.eliminated) {
      return;
    }

    const entry = this.entries.get(player.characterId);
    const img = this.ensureImageLoaded(player.characterId);
    const pose = computeProceduralPose(player, worldTick, inHitstop);

    // Subtle team-colored identification ring under feet when duplicate characters exist
    if (isDuplicateCharacter) {
      const ringColor = player.team === 'blue' ? '#44d6e8' : '#ff5548';
      const cx = Math.round(interpolatedFeet.x);
      const cy = Math.round(interpolatedFeet.y);
      ctx.save();
      ctx.fillStyle = '#120e1a';
      ctx.fillRect(cx - 20, cy - 2, 40, 6);
      ctx.fillStyle = ringColor;
      ctx.fillRect(cx - 18, cy, 36, 2);
      ctx.restore();
    }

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
        Math.round(-anchorPxX),
        Math.round(-anchorPxY),
        Math.round(drawW),
        Math.round(drawH)
      );
    } else {
      ctx.drawImage(
        img,
        stateFrame.x,
        stateFrame.y,
        stateFrame.width,
        stateFrame.height,
        Math.round(-anchorPxX),
        Math.round(-anchorPxY),
        Math.round(drawW),
        Math.round(drawH)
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
    const cx = Math.round(feet.x);
    const tipY = Math.round(feet.y - player.profile.hurtbox.height - 14);
    const badgeColor = player.team === 'blue' ? '#44d6e8' : '#ff5548';
    const label =
      player.controlType === 'cpu'
        ? `C${player.id}`
        : `P${player.humanSlot ?? player.id}`;

    // Stepped pixel-art downward pointer triangle with 1px dark outline
    ctx.save();
    ctx.fillStyle = '#120e1a';
    ctx.fillRect(cx - 10, tipY - 12, 20, 4);
    ctx.fillRect(cx - 8, tipY - 8, 16, 4);
    ctx.fillRect(cx - 4, tipY - 4, 8, 4);
    ctx.fillRect(cx - 2, tipY, 4, 2);

    ctx.fillStyle = badgeColor;
    ctx.fillRect(cx - 8, tipY - 10, 16, 2);
    ctx.fillRect(cx - 6, tipY - 8, 12, 2);
    ctx.fillRect(cx - 4, tipY - 6, 8, 2);
    ctx.fillRect(cx - 2, tipY - 4, 4, 2);

    // Crisp 3x5 bitmap pixel font above pointer (2 world units = 1 internal buffer px)
    drawBitmapPixelText(ctx, label, cx, tipY - 26, badgeColor, '#120e1a', 2);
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
