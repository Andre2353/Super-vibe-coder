import { SIMULATION_CONFIG } from '../config/PhysicsConfig';

export interface LoopTelemetry {
  readonly fps: number;
  readonly tickIndex: number;
  readonly stepsThisFrame: number;
  readonly spiralClampCount: number;
  readonly accumulator: number;
}

export interface DeterministicLoopHooks {
  /** Executes strictly at 60 Hz (FIXED_DT = 1 / 60s). Pure simulation, zero DOM/rendering. */
  readonly onFixedTick: (fixedDt: number, tickIndex: number) => void;
  /** Executes once per display refresh with visual interpolation alpha in [0, 1]. */
  readonly onRenderFrame: (alpha: number, telemetry: LoopTelemetry) => void;
}

export interface FrameScheduler {
  readonly now: () => number;
  readonly requestFrame: (cb: (timestampMs: number) => void) => number;
  readonly cancelFrame: (handle: number) => void;
}

const DEFAULT_RUNTIME_SCHEDULER: FrameScheduler = {
  now: () => performance.now(),
  requestFrame: (cb) =>
    typeof globalThis.requestAnimationFrame === 'function'
      ? globalThis.requestAnimationFrame(cb)
      : 0,
  cancelFrame: (handle) => {
    if (typeof globalThis.cancelAnimationFrame === 'function') {
      globalThis.cancelAnimationFrame(handle);
    }
  },
};

/**
 * Deterministic 60 Hz Fixed-Timestep Accumulator Loop decoupled from monitor refresh rate.
 * Produces smooth [0, 1] visual interpolation alpha for 120Hz/144Hz displays without
 * mutating authoritative simulation step size, and prevents spiral-of-death stalls.
 */
export class FixedTimestepLoop {
  private readonly hooks: DeterministicLoopHooks;
  private readonly scheduler: FrameScheduler;

  private running = false;
  private paused = false;
  private destroyed = false;
  private rafHandle: number | null = null;
  private lastTimestampMs: number | null = null;
  private accumulator = 0;
  private tickIndex = 0;
  private spiralClampCount = 0;

  private fps = 60;
  private frameCounter = 0;
  private fpsWindowStartMs = 0;

  public constructor(hooks: DeterministicLoopHooks, scheduler?: FrameScheduler) {
    this.hooks = hooks;
    this.scheduler = scheduler ?? DEFAULT_RUNTIME_SCHEDULER;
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
    this.fpsWindowStartMs = this.scheduler.now();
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
    this.tickIndex = 0;
    this.spiralClampCount = 0;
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

  public getTickIndex(): number {
    return this.tickIndex;
  }

  public getSpiralClampCount(): number {
    return this.spiralClampCount;
  }

  /**
   * Advances simulation deterministically by a raw frame delta in seconds.
   * Used both by requestAnimationFrame and headless unit / rollback tests.
   */
  public stepDeltaSeconds(rawDeltaSeconds: number): number {
    if (this.destroyed || !this.running) {
      return 0;
    }

    const { FIXED_DT, MAX_FRAME_DELTA_SECONDS, MAX_CATCHUP_STEPS, EPSILON } = SIMULATION_CONFIG;

    if (this.paused) {
      const pausedAlpha = Math.min(1, Math.max(0, this.accumulator / FIXED_DT));
      this.hooks.onRenderFrame(pausedAlpha, this.buildTelemetry(0));
      return 0;
    }

    const safeDelta = Math.max(0, Math.min(rawDeltaSeconds, MAX_FRAME_DELTA_SECONDS));
    this.accumulator += safeDelta;

    let stepsExecuted = 0;
    while (this.accumulator + EPSILON >= FIXED_DT && stepsExecuted < MAX_CATCHUP_STEPS) {
      this.tickIndex += 1;
      this.hooks.onFixedTick(FIXED_DT, this.tickIndex);
      this.accumulator = Math.max(0, this.accumulator - FIXED_DT);
      stepsExecuted += 1;
    }

    if (this.accumulator >= FIXED_DT) {
      this.accumulator %= FIXED_DT;
      this.spiralClampCount += 1;
    }

    const alpha = Math.min(1, Math.max(0, this.accumulator / FIXED_DT));
    this.hooks.onRenderFrame(alpha, this.buildTelemetry(stepsExecuted));
    return stepsExecuted;
  }

  private buildTelemetry(stepsThisFrame: number): LoopTelemetry {
    return {
      fps: this.fps,
      tickIndex: this.tickIndex,
      stepsThisFrame,
      spiralClampCount: this.spiralClampCount,
      accumulator: this.accumulator,
    };
  }

  private scheduleNextFrame(): void {
    if (!this.running || this.destroyed || this.rafHandle !== null) {
      return;
    }
    this.rafHandle = this.scheduler.requestFrame(this.handleAnimationFrame);
  }

  private cancelScheduledFrame(): void {
    if (this.rafHandle !== null) {
      this.scheduler.cancelFrame(this.rafHandle);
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
      this.stepDeltaSeconds(0);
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

    this.stepDeltaSeconds(rawDeltaSeconds);
    this.scheduleNextFrame();
  };
}
