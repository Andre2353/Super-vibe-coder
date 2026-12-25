import {
  FixedTimestepLoop,
  type FrameScheduler,
  type LoopTelemetry,
} from './FixedTimestepLoop';

export type TimeProvider = FrameScheduler;

export interface GameLoopCallbacks {
  onFixedUpdate: (fixedDt: number) => void;
  onRender: (alpha: number, fps: number, telemetry?: LoopTelemetry) => void;
}

/**
 * Engine loop facade delegating directly to FixedTimestepLoop (60 Hz accumulator + alpha).
 */
export class GameLoop {
  private readonly inner: FixedTimestepLoop;

  public constructor(callbacks: GameLoopCallbacks, timeProvider?: TimeProvider) {
    this.inner = new FixedTimestepLoop(
      {
        onFixedTick: (fixedDt) => callbacks.onFixedUpdate(fixedDt),
        onRenderFrame: (alpha, telemetry) => callbacks.onRender(alpha, telemetry.fps, telemetry),
      },
      timeProvider
    );
  }

  public start(): void {
    this.inner.start();
  }

  public pause(): void {
    this.inner.pause();
  }

  public resume(): void {
    this.inner.resume();
  }

  public stop(): void {
    this.inner.stop();
  }

  public reset(): void {
    this.inner.reset();
  }

  public destroy(): void {
    this.inner.destroy();
  }

  public isRunning(): boolean {
    return this.inner.isRunning();
  }

  public isPaused(): boolean {
    return this.inner.isPaused();
  }

  public getFps(): number {
    return this.inner.getFps();
  }

  public getAccumulator(): number {
    return this.inner.getAccumulator();
  }

  public getClampedCatchUpEvents(): number {
    return this.inner.getSpiralClampCount();
  }

  public advanceFrame(rawDeltaSeconds: number): number {
    return this.inner.stepDeltaSeconds(rawDeltaSeconds);
  }
}
