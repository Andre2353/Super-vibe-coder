import { SeededRng } from '../core/SeededRng';
import type { Vector2 } from '../types';

/**
 * Seeded, decaying screen-shake controller scaled by impact launch speed.
 */
export class ScreenShake {
  private readonly rng: SeededRng;
  private intensity = 0;
  private remainingTicks = 0;
  private totalTicks = 1;
  private currentOffset: Vector2 = { x: 0, y: 0 };

  constructor(seed = 0x51a4e01) {
    this.rng = new SeededRng(seed);
  }

  public reset(seed = 0x51a4e01): void {
    this.rng.setState(seed);
    this.intensity = 0;
    this.remainingTicks = 0;
    this.totalTicks = 1;
    this.currentOffset.x = 0;
    this.currentOffset.y = 0;
  }

  public trigger(intensityPx: number, durationTicks: number): void {
    if (intensityPx <= 0 || durationTicks <= 0) {
      return;
    }
    if (intensityPx >= this.intensity || this.remainingTicks <= 0) {
      this.intensity = Math.min(22, intensityPx);
      this.totalTicks = Math.max(1, Math.round(durationTicks));
      this.remainingTicks = this.totalTicks;
    }
  }

  public stepTick(): void {
    if (this.remainingTicks <= 0) {
      this.currentOffset.x = 0;
      this.currentOffset.y = 0;
      this.intensity = 0;
      return;
    }

    const progress = this.remainingTicks / this.totalTicks;
    const damped = this.intensity * progress * progress;
    this.currentOffset.x = Math.round(this.rng.nextSigned() * damped);
    this.currentOffset.y = Math.round(this.rng.nextSigned() * damped);
    this.remainingTicks -= 1;
  }

  public getOffset(): Vector2 {
    return this.currentOffset;
  }
}
