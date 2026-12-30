import {
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  type ArenaDefinition,
  type Vector2,
} from '../types';

const DEFAULT_MIN_CAMERA_ZOOM = 0.58;
const DEFAULT_MAX_CAMERA_ZOOM = 1.16;
const HORIZONTAL_PADDING = 250;
const VERTICAL_PADDING = 185;
const PAN_SMOOTHING = 0.14;
const ZOOM_SMOOTHING = 0.09;

/**
 * Dynamic Platform Fighter camera framing all living fighters (1v1 up to 3v3)
 * with smooth lerp pan, adaptive bounding-box zoom, and arena boundary clamping.
 * Never mutates authoritative world coordinates.
 */
export class Camera {
  public x = 800;
  public y = 520;
  public zoom = 1;
  public viewportWidth: number = CANVAS_WIDTH;
  public viewportHeight: number = CANVAS_HEIGHT;

  private offsetX = 0;
  private offsetY = 0;

  public setViewport(width: number, height: number): void {
    this.viewportWidth = Math.max(1, width);
    this.viewportHeight = Math.max(1, height);
  }

  public setOffset(x: number, y: number): void {
    this.offsetX = x;
    this.offsetY = y;
  }

  public resetToArena(arena: ArenaDefinition): void {
    const [s1, s2] = arena.spawnPoints;
    this.x = (s1.x + s2.x) * 0.5;
    this.y = (s1.y + s2.y) * 0.5 - 50;
    this.zoom = 0.96;
    this.offsetX = 0;
    this.offsetY = 0;
    this.clampViewport(arena);
  }

  public updateFraming(
    targets: readonly Vector2[],
    arena: ArenaDefinition,
    lastStockDrama = false,
    focusBias?: Vector2
  ): void {
    if (targets.length === 0) {
      return;
    }

    let minX = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let minY = Number.POSITIVE_INFINITY;
    let maxY = Number.NEGATIVE_INFINITY;

    for (const pt of targets) {
      if (pt.x < minX) minX = pt.x;
      if (pt.x > maxX) maxX = pt.x;
      if (pt.y < minY) minY = pt.y;
      if (pt.y > maxY) maxY = pt.y;
    }

    const bounds = arena.cameraBounds;
    minX = Math.max(bounds.left + 60, Math.min(bounds.right - 60, minX));
    maxX = Math.max(bounds.left + 60, Math.min(bounds.right - 60, maxX));
    minY = Math.max(bounds.top + 60, Math.min(bounds.bottom - 60, minY));
    maxY = Math.max(bounds.top + 60, Math.min(bounds.bottom - 60, maxY));

    const targetCenterX = (minX + maxX) * 0.5 + (focusBias?.x ?? 0);
    const targetCenterY = (minY + maxY) * 0.5 - 28 + (focusBias?.y ?? 0);

    const spanX = Math.max(320, maxX - minX + HORIZONTAL_PADDING * 2);
    const spanY = Math.max(240, maxY - minY + VERTICAL_PADDING * 2);

    const minZoom = arena.cameraZoomLimits?.min ?? DEFAULT_MIN_CAMERA_ZOOM;
    const maxZoom = arena.cameraZoomLimits?.max ?? DEFAULT_MAX_CAMERA_ZOOM;

    const fitZoomX = this.viewportWidth / spanX;
    const fitZoomY = this.viewportHeight / spanY;
    const dramaBoost = lastStockDrama ? 0.07 : 0;
    const desiredZoom = Math.min(
      maxZoom,
      Math.max(minZoom, Math.min(fitZoomX, fitZoomY) + dramaBoost)
    );

    this.zoom += (desiredZoom - this.zoom) * ZOOM_SMOOTHING;
    this.x += (targetCenterX - this.x) * PAN_SMOOTHING;
    this.y += (targetCenterY - this.y) * PAN_SMOOTHING;

    this.clampViewport(arena);
  }

  public clampViewport(arena: ArenaDefinition): void {
    const bounds = arena.cameraBounds;
    const halfVisibleW = (this.viewportWidth * 0.5) / this.zoom;
    const halfVisibleH = (this.viewportHeight * 0.5) / this.zoom;

    const boundsW = bounds.right - bounds.left;
    const boundsH = bounds.bottom - bounds.top;

    if (boundsW > halfVisibleW * 2) {
      this.x = Math.min(bounds.right - halfVisibleW, Math.max(bounds.left + halfVisibleW, this.x));
    } else {
      this.x = (bounds.left + bounds.right) * 0.5;
    }

    if (boundsH > halfVisibleH * 2) {
      this.y = Math.min(bounds.bottom - halfVisibleH, Math.max(bounds.top + halfVisibleH, this.y));
    } else {
      this.y = (bounds.top + bounds.bottom) * 0.5;
    }
  }

  public worldToScreen(worldPos: Vector2): Vector2 {
    return {
      x: (worldPos.x - this.x) * this.zoom + this.viewportWidth * 0.5 + this.offsetX,
      y: (worldPos.y - this.y) * this.zoom + this.viewportHeight * 0.5 + this.offsetY,
    };
  }

  public screenToWorld(screenPos: Vector2): Vector2 {
    return {
      x: (screenPos.x - this.viewportWidth * 0.5 - this.offsetX) / this.zoom + this.x,
      y: (screenPos.y - this.viewportHeight * 0.5 - this.offsetY) / this.zoom + this.y,
    };
  }

  public applyTransform(ctx: CanvasRenderingContext2D): void {
    const dpr =
      typeof window !== 'undefined'
        ? Math.min(window.devicePixelRatio || 1, 2)
        : 1;
    const tx = Math.round((this.viewportWidth * 0.5 - this.x * this.zoom + this.offsetX) * dpr);
    const ty = Math.round((this.viewportHeight * 0.5 - this.y * this.zoom + this.offsetY) * dpr);
    ctx.setTransform(this.zoom * dpr, 0, 0, this.zoom * dpr, tx, ty);
  }
}
