import { resolveFighterSkin } from '../../data/fighters/skins';
import { getFighterVisualModel } from '../../data/fighters/visualModels';
import manifestJson from '../../data/sprites-manifest.json';
import type { FighterSpriteEntry, SpritesManifest } from '../../types/manifest';
import { computeProceduralPose } from '../effects/AnimationController';
import type { PlayerRuntime, Vector2 } from '../types';
import { drawBitmapPixelText } from './PixelArtAtlas';

const manifest = manifestJson as SpritesManifest;

/**
 * Loads fighter spritesheets once from `sprites-manifest.json` and renders
 * pixel-crisp posed keyframes (`imageSmoothingEnabled = false`) aligned to feet anchors,
 * plus dash afterimages, special_windup telegraph glow, and weapon smear arcs.
 */
export class SpriteRenderer {
  private readonly entries = new Map<string, FighterSpriteEntry>();
  private readonly images = new Map<string, HTMLImageElement>();
  private readonly tintCanvas: HTMLCanvasElement | null;
  private readonly tintCtx: CanvasRenderingContext2D | null;

  public constructor() {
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
    if (player.eliminated) {
      return;
    }

    const entry = this.entries.get(player.characterId);
    const img = this.ensureImageLoaded(player.characterId);
    const pose = computeProceduralPose(player, worldTick, inHitstop);
    const activeSkin = resolveFighterSkin(player, isDuplicateCharacter);

    if (!entry || !img || !img.complete || img.naturalWidth === 0) {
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

    const stateFrame = entry.states[player.animationState] ?? entry.states.idle;
    const visualModel = getFighterVisualModel(player.characterId);
    const feetAnchor = visualModel?.feetAnchor ?? entry.anchor;
    const weaponPivot = visualModel?.weaponPivot ?? { x: 0.65, y: 0.5 };
    const drawW = entry.frameWidth * player.profile.spriteScale;
    const drawH = entry.frameHeight * player.profile.spriteScale;
    const anchorPxX = drawW * feetAnchor.x;
    const anchorPxY = drawH * feetAnchor.y;

    const activeFacing = player.combat.activeAttack
      ? player.combat.activeAttack.facing
      : player.combat.activeSpecial
        ? player.combat.activeSpecial.facing
        : player.physics.facing;

    // 1. Afterimages for dash_start, dash_pivot, dodge, air_dodge, fast_fall, tumble & Samurai Iai
    if (activeSkin) {
      ctx.save();
      ctx.globalAlpha = activeSkin.isBossVariant
        ? 0.24 + ((worldTick >> 2) % 2) * 0.1
        : 0.2;
      ctx.fillStyle = activeSkin.auraColor;
      const hb = player.profile.hurtbox;
      ctx.fillRect(
        Math.round(interpolatedFeet.x - hb.width * 0.6),
        Math.round(interpolatedFeet.y - hb.height - 6),
        Math.round(hb.width * 1.2),
        Math.round(hb.height + 6)
      );
      if (activeSkin.isBossVariant) {
        ctx.globalAlpha = 0.72;
        ctx.fillStyle = activeSkin.rimColor;
        ctx.fillRect(
          Math.round(interpolatedFeet.x - 16),
          Math.round(interpolatedFeet.y - hb.height - 10),
          32,
          3
        );
      }
      ctx.restore();
    }

    if (pose.afterimageCount > 0) {
      const vx = player.physics.velocity.x;
      const vy = player.physics.velocity.y;
      const trailNorm = Math.hypot(vx, vy) || 1;
      const stepX = Math.max(-14, Math.min(14, (-vx / trailNorm) * 10));
      const stepY = Math.max(-10, Math.min(10, (-vy / trailNorm) * 8));

      for (let g = pose.afterimageCount; g >= 1; g--) {
        ctx.save();
        ctx.imageSmoothingEnabled = false;
        ctx.globalAlpha = Math.max(0.12, 0.34 - g * 0.08);
        ctx.translate(
          Math.round(interpolatedFeet.x + pose.offsetX + stepX * g),
          Math.round(interpolatedFeet.y + pose.offsetY + stepY * g)
        );
        ctx.rotate(pose.rotationRad);
        ctx.scale(activeFacing * pose.scaleX, pose.scaleY);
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
        ctx.restore();
      }
    }

    // 2. Primary fighter sprite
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

    const pivotX = Math.round(drawW * weaponPivot.x - anchorPxX);
    const pivotY = Math.round(drawH * weaponPivot.y - anchorPxY);

    // 3. Special windup telegraph glow anchored to weaponPivot
    if (pose.telegraphGlow) {
      const pulseR = 10 + (worldTick % 4) * 3;
      ctx.globalAlpha = 0.78;
      ctx.fillStyle = player.profile.accentColor;
      ctx.fillRect(pivotX - pulseR, pivotY - pulseR, pulseR * 2, pulseR * 2);
      ctx.fillStyle = '#ffffff';
      const inner = Math.max(4, Math.round(pulseR * 0.45));
      ctx.fillRect(pivotX - inner, pivotY - inner, inner * 2, inner * 2);
    }

    // 4. Crisp weapon smear arc anchored to weaponPivot during active attack frames
    if (pose.smearArc) {
      ctx.globalAlpha = 0.68;
      ctx.fillStyle = player.profile.accentColor;
      ctx.fillRect(pivotX, pivotY - 18, 22, 6);
      ctx.fillRect(pivotX + 14, pivotY - 12, 16, 20);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(pivotX + 16, pivotY - 10, 6, 14);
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
