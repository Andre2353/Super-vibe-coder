import { describe, expect, it } from 'vitest';
import { GameLoop, type TimeProvider } from '../core/GameLoop';
import {
  decodeInputMask,
  encodeInputMask,
  InputManager,
} from '../input/InputManager';
import { FIXED_DT, MAX_CATCHUP_STEPS, MAX_FRAME_TIME } from '../types';

function createMockTimeProvider() {
  let currentMs = 0;
  let nextHandle = 1;
  const callbacks = new Map<number, (ts: number) => void>();

  const provider: TimeProvider = {
    now: () => currentMs,
    requestFrame: (cb) => {
      const id = nextHandle++;
      callbacks.set(id, cb);
      return id;
    },
    cancelFrame: (id) => {
      callbacks.delete(id);
    },
  };

  return {
    provider,
    getPendingFrameCount: () => callbacks.size,
    stepRaf: (deltaMs: number) => {
      currentMs += deltaMs;
      const entries = [...callbacks.entries()];
      callbacks.clear();
      for (const [, cb] of entries) {
        cb(currentMs);
      }
    },
  };
}

describe('GameLoop — Fixed 60 Hz Timestep & Lifecycle (19.1)', () => {
  it('advances strictly in FIXED_DT (1/60s) increments via accumulator', () => {
    const mock = createMockTimeProvider();
    const dts: number[] = [];
    let renders = 0;

    const loop = new GameLoop(
      {
        onFixedUpdate: (dt) => dts.push(dt),
        onRender: () => {
          renders += 1;
        },
      },
      mock.provider
    );

    loop.start();
    expect(loop.advanceFrame(FIXED_DT * 0.5)).toBe(0);
    expect(dts.length).toBe(0);
    expect(renders).toBe(1);

    expect(loop.advanceFrame(FIXED_DT * 2.6)).toBe(3);
    expect(dts).toEqual([FIXED_DT, FIXED_DT, FIXED_DT]);
  });

  it('clamps excessive frame deltas to MAX_FRAME_TIME (0.25s = 15 ticks)', () => {
    const mock = createMockTimeProvider();
    let updates = 0;

    const loop = new GameLoop(
      {
        onFixedUpdate: () => {
          updates += 1;
        },
        onRender: () => {},
      },
      mock.provider
    );

    loop.start();
    const executed = loop.advanceFrame(2.5); // Simulates 2.5s browser stall (> MAX_FRAME_TIME)
    expect(MAX_FRAME_TIME).toBe(0.25);
    expect(executed).toBe(MAX_CATCHUP_STEPS);
    expect(updates).toBe(15);
  });

  it('supports pause, resume, stop, and prevents duplicate rAF loops', () => {
    const mock = createMockTimeProvider();
    let updates = 0;

    const loop = new GameLoop(
      {
        onFixedUpdate: () => {
          updates += 1;
        },
        onRender: () => {},
      },
      mock.provider
    );

    loop.start();
    loop.start(); // Calling start() twice must never schedule a second loop
    expect(mock.getPendingFrameCount()).toBe(1);

    loop.pause();
    expect(loop.isPaused()).toBe(true);
    expect(loop.advanceFrame(FIXED_DT * 4)).toBe(0);
    expect(updates).toBe(0);

    loop.resume();
    expect(loop.isPaused()).toBe(false);
    expect(loop.advanceFrame(FIXED_DT * 2)).toBe(2);
    expect(updates).toBe(2);

    loop.destroy();
    expect(mock.getPendingFrameCount()).toBe(0);
    expect(loop.advanceFrame(FIXED_DT * 2)).toBe(0);
  });

  it('normalizes P1/P2 keys, rejects auto-repeat, and round-trips bitmasks', () => {
    const input = new InputManager();
    let debugToggles = 0;
    input.setDebugToggleHandler(() => {
      debugToggles += 1;
    });

    input.processKeyEvent('keydown', 'KeyD', 'd', false);
    input.processKeyEvent('keydown', 'KeyW', 'w', false);
    input.processKeyEvent('keydown', 'Semicolon', ';', false);
    input.processKeyEvent('keydown', 'F3', 'F3', false);
    input.processKeyEvent('keydown', 'F3', 'F3', true); // auto-repeat ignored

    expect(debugToggles).toBe(1);

    const p1 = input.consumePlayerFrame(1);
    const p2 = input.consumePlayerFrame(2);
    expect(p1.right).toBe(true);
    expect(p1.jumpPressed).toBe(true);
    expect(p2.dodgePressed).toBe(true);

    const mask = encodeInputMask(p1);
    const decoded = decodeInputMask(mask, 0);
    expect(decoded.right).toBe(true);
    expect(decoded.jumpPressed).toBe(true);

    // Next tick without new keydown clears edge press while preserving held right
    const p1Next = input.consumePlayerFrame(1);
    expect(p1Next.right).toBe(true);
    expect(p1Next.jumpPressed).toBe(false);
  });
});
