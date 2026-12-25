import { CpuController } from '../ai/CpuController';
import { stepWorldTick } from '../core/GameState';
import type { World } from '../core/World';
import { createEmptyInputFrame, decodeInputMask } from '../input/InputManager';
import type { PlayerInputFrame } from '../types';
import { applyWorldSnapshot, type NetWorldSnapshot } from './SnapshotSerializer';

export const NET_CONFIG = {
  MAX_ROLLBACK_TICKS: 6,
  MIN_INPUT_DELAY_TICKS: 1,
  MAX_INPUT_DELAY_1V1: 2,
  MAX_INPUT_DELAY_3V3: 3,
  HOST_TIMEOUT_MS: 6000,
  PING_INTERVAL_MS: 1500,
  RTT_MEDIUM_THRESHOLD_MS: 45,
  RTT_HIGH_THRESHOLD_MS: 100,
} as const;

export interface RollbackReconcileResult {
  rolledBackTicks: number;
  correctedDesync: boolean;
  authoritativeTick: number;
}

export interface RollbackTelemetry {
  lastAuthoritativeTick: number;
  totalRollbacks: number;
  lastRollbackDepth: number;
  desyncCorrections: number;
}

/**
 * Computes an adaptive input-delay clamp based on measured RTT and active fighter count.
 * In 3v3 (4..6 fighters), allows up to 3 ticks of delay to prevent rollback oscillation.
 */
export function computeAdaptiveInputDelayTicks(
  pingMs: number | null,
  playerCount: number
): number {
  const maxDelay =
    playerCount >= 4 ? NET_CONFIG.MAX_INPUT_DELAY_3V3 : NET_CONFIG.MAX_INPUT_DELAY_1V1;

  if (pingMs === null || !Number.isFinite(pingMs) || pingMs < NET_CONFIG.RTT_MEDIUM_THRESHOLD_MS) {
    return NET_CONFIG.MIN_INPUT_DELAY_TICKS;
  }
  if (pingMs < NET_CONFIG.RTT_HIGH_THRESHOLD_MS) {
    return Math.min(2, maxDelay);
  }
  return maxDelay;
}

const NEUTRAL_INPUT = createEmptyInputFrame();

/**
 * Lightweight P2P rollback & input-reconciliation manager for Guest prediction.
 * Restores authoritative Host snapshots and re-simulates only unacknowledged local ticks
 * (capped at `MAX_ROLLBACK_TICKS`) with side-effect suppression so hitstop, afterimages,
 * drop-through timers, and VFX/audio events are never duplicated.
 */
export class RollbackManager {
  private readonly localInputHistory = new Map<number, number>();
  private readonly cpu = new CpuController();

  private lastAuthoritativeTick = 0;
  private totalRollbacks = 0;
  private lastRollbackDepth = 0;
  private desyncCorrections = 0;

  public recordLocalInput(tick: number, mask: number): void {
    this.localInputHistory.set(tick, mask & 0xff);
    const pruneBefore = tick - NET_CONFIG.MAX_ROLLBACK_TICKS * 2;
    for (const key of this.localInputHistory.keys()) {
      if (key < pruneBefore) {
        this.localInputHistory.delete(key);
      }
    }
  }

  public getTelemetry(): RollbackTelemetry {
    return {
      lastAuthoritativeTick: this.lastAuthoritativeTick,
      totalRollbacks: this.totalRollbacks,
      lastRollbackDepth: this.lastRollbackDepth,
      desyncCorrections: this.desyncCorrections,
    };
  }

  public reset(): void {
    this.localInputHistory.clear();
    this.cpu.reset();
    this.lastAuthoritativeTick = 0;
    this.totalRollbacks = 0;
    this.lastRollbackDepth = 0;
    this.desyncCorrections = 0;
  }

  public reconcileWithHostSnapshot(
    world: World,
    snapshot: NetWorldSnapshot,
    localHumanSlot: 1 | 2,
    latestLocalTick: number,
    fixedDt: number
  ): RollbackReconcileResult {
    const correctedDesync =
      world.tick === snapshot.tick && world.getStateHash() !== snapshot.stateHash;

    // Restore exact authoritative state including hitstop, dropThroughTicks,
    // passive counters (stacks/timer/cooldown), dash/afterimage timers, and PRNG.
    applyWorldSnapshot(world, snapshot);

    if (correctedDesync) {
      this.desyncCorrections += 1;
    }

    const rawDelta = Math.max(0, latestLocalTick - snapshot.tick);
    const reSimTicks = Math.min(NET_CONFIG.MAX_ROLLBACK_TICKS, rawDelta);

    this.lastAuthoritativeTick = snapshot.tick;
    this.lastRollbackDepth = reSimTicks;

    if (world.phase === 'fighting' && reSimTicks > 0) {
      this.totalRollbacks += 1;
      // Suppress transient rollback side effects by draining and discarding events
      // generated during re-simulation. Only authoritative Host snapshot.events are dispatched.
      world.drainEvents();
      this.cpu.reset();

      for (let step = 1; step <= reSimTicks; step++) {
        const simTick = snapshot.tick + step;
        const currMask = this.localInputHistory.get(simTick) ?? 0;
        const prevMask = this.localInputHistory.get(simTick - 1) ?? 0;
        const localFrame = decodeInputMask(currMask, prevMask);

        const frames: PlayerInputFrame[] = world.players.map((p) => {
          if (p.controlType === 'human' && p.humanSlot === localHumanSlot) {
            return localFrame;
          }
          if (p.controlType === 'cpu') {
            return this.cpu.computeInputFrame(world, p.id, p.cpuDifficulty ?? 'medium');
          }
          return NEUTRAL_INPUT;
        });

        stepWorldTick(world, frames, fixedDt);
        world.drainEvents();
      }
    }

    // Prune acknowledged history strictly older than the snapshot window
    const pruneBefore = snapshot.tick - NET_CONFIG.MAX_ROLLBACK_TICKS;
    for (const key of this.localInputHistory.keys()) {
      if (key < pruneBefore) {
        this.localInputHistory.delete(key);
      }
    }

    return {
      rolledBackTicks: reSimTicks,
      correctedDesync,
      authoritativeTick: snapshot.tick,
    };
  }
}
