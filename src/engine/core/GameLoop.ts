import { FIXED_DT, MAX_CATCHUP_STEPS, MAX_FRAME_TIME } from '../types';

export interface GameLoopCallbacks {
  onFixedUpdate: (fixedDt: number) => void;
  onRender: (alpha: number, fps: number) => void;
}

export interface TimeProvider {
  now: () => number;
  requestFrame: (cb: (timestampMs: number) => void) => number;
  cancelFrame: (handle: number) => void;
}

const defaultBrowserTimeProvider: TimeProvider = {
  now: () => performance.now(),
  requestFrame: (cb) => window.requestAnimationFrame(cb),
  cancelFrame: (handle) => window.cancelAnimationFrame(handle),
};

/**
 * Fixed-timestep 60 Hz simulation loop decoupled from monitor refresh rate.
 *
 * Catch-up policy:
 * 1. Raw frame delta is clamped to MAX_FRAME_TIME (0.25s = 15 ticks).
 * 2. Simulation advances strictly in discrete FIXED_DT (1/60s) steps.
 * 3. If accumulator still exceeds MAX_CATCHUP_STEPS in a single frame,
 *    excess residual time is clamped and counted in `clampedCatchUpEvents`
 *    so a stalled tab cannot trigger a spiral of death (apparent speed slows
 *    gracefully rather than freezing).
 */
export class GameLoop {
  private readonly callbacks: GameLoopCallbacks;
  private readonly time: TimeProvider;

  private running = false;
  private paused = false;
  private destroyed = false;
  private rafHandle: number | null = null;
  private lastTimestampMs: number | null = null;
  private accumulator = 0;
  private clampedCatchUpEvents = 0;

  private fps = 60;
  private frameCounter = 0;
  private fpsWindowStartMs = 0;

  constructor(callbacks: GameLoopCallbacks, timeProvider?: TimeProvider) {
    this.callbacks = callbacks;
    this.time = timeProvider ?? defaultBrowserTimeProvider;
  }

  public start(): void {
    if (this.destroyed || this.running) {
      return;
    }
    this.running = true;
    this.paused = false;
    this.accumulator = 0;
    this.lastTimestampMs = null;
    this.frameCounter = 0;
    this.fpsWindowStartMs = this.time.now();
    this.scheduleNextFrame();
  }

  public pause(): void {
    if (!this.running || this.paused) {
      return;
    }
    this.paused = true;
  }

  public resume(): void {
    if (!this.running || !this.paused || this.destroyed) {
      return;
    }
    this.paused = false;
    this.lastTimestampMs = null;
    this.accumulator = 0;
  }

  public stop(): void {
    this.running = false;
    this.paused = false;
    this.cancelScheduledFrame();
    this.lastTimestampMs = null;
    this.accumulator = 0;
  }

  public reset(): void {
    this.accumulator = 0;
    this.lastTimestampMs = null;
    this.clampedCatchUpEvents = 0;
  }

  public destroy(): void {
    this.stop();
    this.destroyed = true;
  }

  public isRunning(): boolean {
    return this.running;
  }

  public isPaused(): boolean {
    return this.paused;
  }

  public getFps(): number {
    return this.fps;
  }

  public getAccumulator(): number {
    return this.accumulator;
  }

  public getClampedCatchUpEvents(): number {
    return this.clampedCatchUpEvents;
  }

  /**
   * Advances the loop deterministically by a raw frame delta in seconds.
   * Useful both internally for rAF ticks and directly in automated unit tests.
   */
  public advanceFrame(rawDeltaSeconds: number): number {
    if (this.destroyed || !this.running) {
      return 0;
    }

    if (this.paused) {
      const pausedAlpha = Math.min(1, Math.max(0, this.accumulator / FIXED_DT));
      this.callbacks.onRender(pausedAlpha, this.fps);
      return 0;
    }

    const safeDelta = Math.max(0, Math.min(rawDeltaSeconds, MAX_FRAME_TIME));
    this.accumulator += safeDelta;

    let stepsExecuted = 0;
    while (this.accumulator >= FIXED_DT - 1e-9 && stepsExecuted < MAX_CATCHUP_STEPS) {
      this.callbacks.onFixedUpdate(FIXED_DT);
      this.accumulator = Math.max(0, this.accumulator - FIXED_DT);
      stepsExecuted += 1;
    }

    if (this.accumulator >= FIXED_DT) {
      this.accumulator = this.accumulator % FIXED_DT;
      this.clampedCatchUpEvents += 1;
    }

    const alpha = Math.min(1, Math.max(0, this.accumulator / FIXED_DT));
    this.callbacks.onRender(alpha, this.fps);
    return stepsExecuted;
  }

  private scheduleNextFrame(): void {
    if (!this.running || this.destroyed || this.rafHandle !== null) {
      return;
    }
    this.rafHandle = this.time.requestFrame(this.handleAnimationFrame);
  }

  private cancelScheduledFrame(): void {
    if (this.rafHandle !== null) {
      this.time.cancelFrame(this.rafHandle);
      this.rafHandle = null;
    }
  }

  private readonly handleAnimationFrame = (timestampMs: number): void => {
    this.rafHandle = null;
    if (!this.running || this.destroyed) {
      return;
    }

    if (this.lastTimestampMs === null) {
      this.lastTimestampMs = timestampMs;
      this.fpsWindowStartMs = timestampMs;
      this.advanceFrame(FIXED_DT);
      this.scheduleNextFrame();
      return;
    }

    const rawDeltaSeconds = (timestampMs - this.lastTimestampMs) / 1000;
    this.lastTimestampMs = timestampMs;

    this.frameCounter += 1;
    const fpsElapsedMs = timestampMs - this.fpsWindowStartMs;
    if (fpsElapsedMs >= 500) {
      this.fps = Math.round((this.frameCounter * 1000) / fpsElapsedMs);
      this.frameCounter = 0;
      this.fpsWindowStartMs = timestampMs;
    }

    this.advanceFrame(rawDeltaSeconds);
    this.scheduleNextFrame();
  };
}
