import { describe, expect, it, vi } from 'vitest';
import { createEmptyInputFrame, INPUT_BIT_DOWN, INPUT_BIT_RIGHT } from '../input/InputManager';
import { stepWorldTick } from '../core/GameState';
import { buildPresetFighterConfigs } from '../core/TeamConfig';
import { World } from '../core/World';
import { NetSession } from '../net/NetSession';
import type { INetTransport, TransportCallbacks } from '../net/PeerTransport';
import {
  computeAdaptiveInputDelayTicks,
  NET_CONFIG,
  RollbackManager,
} from '../net/RollbackManager';
import {
  applyWorldSnapshot,
  captureWorldSnapshot,
  type NetMessage,
} from '../net/SnapshotSerializer';
import { FIXED_DT } from '../types';

function createMockTransport() {
  let callbacks: TransportCallbacks | null = null;
  const sent: NetMessage[] = [];
  const destroy = vi.fn();

  const transport: INetTransport = {
    host(roomCode, cb) {
      callbacks = cb;
      cb.onOpen(roomCode);
    },
    join(_roomCode, cb) {
      callbacks = cb;
      cb.onOpen('SVC-1234');
    },
    send(msg) {
      sent.push(msg);
    },
    destroy,
  };

  return {
    transport,
    sent,
    destroy,
    getCallbacks: () => callbacks!,
  };
}

describe('Phase 4 — P2P Snapshot Parity, Lightweight Rollback & Resilience', () => {
  it('preserves full passive counters, dropThroughTicks, dash/afterimage timers, hitstop, and rng across snapshot round-trip and FNV-1a hash (3v3)', () => {
    const fighters = buildPresetFighterConfigs('3v3', 'samurai', 'elfo', 'off');
    const hostWorld = new World({
      seed: 0x42424242,
      arenaId: 'bastilha_flutuante',
      fighters,
      stocks: 3,
    });
    hostWorld.phase = 'fighting';

    const p0 = hostWorld.players[0]!;
    p0.combat.passiveStacks = 3;
    p0.combat.passiveTimerTicks = 42;
    p0.combat.passiveCooldownTicks = 135;
    p0.combat.hitstopTicks = 5;
    p0.combat.specialCooldownTicks = 180;
    p0.physics.dropThroughTicks = 9;
    p0.physics.coyoteTicks = 4;
    p0.physics.dashPivotTicks = 3;
    p0.physics.initialDashTicks = 6;
    p0.physics.wallNormalX = -1;
    p0.physics.ledgeRegrabCount = 2;
    p0.physics.ledgeReleaseCooldownTicks = 14;
    p0.physics.jumpsRemaining = 1;
    p0.combat.dodgeTicksRemaining = 5;
    p0.combat.dodgeCooldownTicks = 28;
    hostWorld.rng.next();

    const baseHash = hostWorld.getStateHash();
    const snap = captureWorldSnapshot(hostWorld, []);

    expect(snap.players).toHaveLength(6);
    expect(snap.players[0]?.pc).toBe(135);
    expect(snap.players[0]?.dt).toBe(9);
    expect(snap.players[0]?.dp).toBe(3);
    expect(snap.players[0]?.idash).toBe(6);
    expect(snap.players[0]?.hsl).toBe(5);
    expect(snap.rng).toBe(hostWorld.rng.getState());

    const guestWorld = new World({
      seed: 0x11111111,
      arenaId: 'bastilha_flutuante',
      fighters,
      stocks: 3,
    });
    guestWorld.phase = 'fighting';
    applyWorldSnapshot(guestWorld, snap);

    expect(guestWorld.getStateHash()).toBe(baseHash);
    const gp0 = guestWorld.players[0]!;
    expect(gp0.combat.passiveStacks).toBe(3);
    expect(gp0.combat.passiveTimerTicks).toBe(42);
    expect(gp0.combat.passiveCooldownTicks).toBe(135);
    expect(gp0.physics.dropThroughTicks).toBe(9);
    expect(gp0.physics.dashPivotTicks).toBe(3);
    expect(gp0.physics.initialDashTicks).toBe(6);
    expect(gp0.combat.hitstopTicks).toBe(5);

    // Mutating passiveCooldownTicks, dropThroughTicks, or dashPivotTicks must alter FNV-1a hash
    gp0.combat.passiveCooldownTicks = 136;
    expect(guestWorld.getStateHash()).not.toBe(baseHash);
    gp0.combat.passiveCooldownTicks = 135;

    gp0.physics.dropThroughTicks = 8;
    expect(guestWorld.getStateHash()).not.toBe(baseHash);
    gp0.physics.dropThroughTicks = 9;

    gp0.physics.dashPivotTicks = 2;
    expect(guestWorld.getStateHash()).not.toBe(baseHash);
    gp0.physics.dashPivotTicks = 3;

    expect(guestWorld.getStateHash()).toBe(baseHash);
  });

  it('reconciles Guest rollback without duplicating hitstop, afterimage dash timers, dropThroughTicks, or events', () => {
    const fighters = buildPresetFighterConfigs('1v1', 'samurai', 'elfo', 'off');
    const hostWorld = new World({
      seed: 0x77777777,
      arenaId: 'bastilha_flutuante',
      fighters,
      stocks: 3,
    });
    const guestWorld = new World({
      seed: 0x77777777,
      arenaId: 'bastilha_flutuante',
      fighters,
      stocks: 3,
    });
    hostWorld.phase = 'fighting';
    guestWorld.phase = 'fighting';

    // Seed exact initial timers to guard against duplication on rollback
    hostWorld.players[1]!.combat.hitstopTicks = 4;
    hostWorld.players[1]!.physics.dropThroughTicks = 10;
    hostWorld.players[1]!.physics.initialDashTicks = 6;
    hostWorld.players[1]!.combat.passiveCooldownTicks = 90;

    // Advance Host to tick 1 and capture authoritative snapshot
    const neutral = createEmptyInputFrame();
    const hostSnap = captureWorldSnapshot(hostWorld, []);

    // Guest simulates 3 unacknowledged predicted ticks locally with RIGHT + DOWN held
    const rollback = new RollbackManager();
    const mask = INPUT_BIT_RIGHT | INPUT_BIT_DOWN;
    for (let t = 1; t <= 3; t++) {
      rollback.recordLocalInput(t, mask);
      stepWorldTick(
        guestWorld,
        [neutral, { ...neutral, right: true, down: true, downPressed: t === 1 }],
        FIXED_DT
      );
      guestWorld.drainEvents();
    }

    // Reconcile Guest with Host snapshot at tick 0 while Guest is at local tick 3
    const result = rollback.reconcileWithHostSnapshot(guestWorld, hostSnap, 2, 3, FIXED_DT);

    expect(result.rolledBackTicks).toBe(3);
    expect(result.authoritativeTick).toBe(0);
    // Rollback must suppress all queued events so audio/particles/afterimages never double-fire
    expect(guestWorld.drainEvents()).toHaveLength(0);

    // During 3 ticks of local hitstop (authoritative hitstopTicks = 4),
    // hitstop counts down cleanly to 1 and freezes dropThrough, initialDash, and passiveCooldown at exact values (never duplicated).
    expect(guestWorld.players[1]!.combat.hitstopTicks).toBe(1);
    expect(guestWorld.players[1]!.physics.dropThroughTicks).toBe(10);
    expect(guestWorld.players[1]!.physics.initialDashTicks).toBe(6);
    expect(guestWorld.players[1]!.combat.passiveCooldownTicks).toBe(90);

    // Now build an independent reference world executing the exact same 3 ticks from hostSnap
    const refWorld = new World({
      seed: 0x77777777,
      arenaId: 'bastilha_flutuante',
      fighters,
      stocks: 3,
    });
    applyWorldSnapshot(refWorld, hostSnap);
    for (let t = 1; t <= 3; t++) {
      stepWorldTick(
        refWorld,
        [neutral, { ...neutral, right: true, down: true, downPressed: t === 1 }],
        FIXED_DT
      );
      refWorld.drainEvents();
    }

    expect(guestWorld.getStateHash()).toBe(refWorld.getStateHash());

    // After hitstop clears on tick 4 and resumes on tick 5, rollback must still match reference bit-for-bit
    const postHitstopRollback = rollback.reconcileWithHostSnapshot(guestWorld, hostSnap, 2, 5, FIXED_DT);
    expect(postHitstopRollback.rolledBackTicks).toBe(5);
    expect(guestWorld.players[1]!.combat.hitstopTicks).toBe(0);
    expect(guestWorld.players[1]!.physics.dropThroughTicks).toBe(9);
    expect(guestWorld.players[1]!.combat.passiveCooldownTicks).toBe(89);

    // Rollback depth must be capped at MAX_ROLLBACK_TICKS
    const capped = rollback.reconcileWithHostSnapshot(guestWorld, hostSnap, 2, 30, FIXED_DT);
    expect(capped.rolledBackTicks).toBe(NET_CONFIG.MAX_ROLLBACK_TICKS);
  });

  it('clamps adaptive input delay cleanly for 1v1 vs 3v3 across RTT bands', () => {
    expect(computeAdaptiveInputDelayTicks(null, 2)).toBe(1);
    expect(computeAdaptiveInputDelayTicks(15, 2)).toBe(1);
    expect(computeAdaptiveInputDelayTicks(65, 2)).toBe(2);
    expect(computeAdaptiveInputDelayTicks(180, 2)).toBe(2); // 1v1 capped at 2f

    expect(computeAdaptiveInputDelayTicks(null, 6)).toBe(1);
    expect(computeAdaptiveInputDelayTicks(15, 6)).toBe(1);
    expect(computeAdaptiveInputDelayTicks(65, 6)).toBe(2);
    expect(computeAdaptiveInputDelayTicks(180, 6)).toBe(3); // 3v3 capped at 3f
  });

  it('disconnects cleanly on Host/Peer heartbeat timeout and tears down on leaveRoom/destroy', () => {
    let now = 10_000;
    const mock = createMockTransport();
    const session = new NetSession({}, mock.transport, () => now);

    session.joinRoom('SVC-1234');
    mock.getCallbacks().onPeerConnected();
    expect(session.getState().status).toBe('lobby');

    // Receive lobby_sync starting match
    mock.getCallbacks().onMessage({
      type: 'lobby_sync',
      state: {
        ...session.getState().lobby,
        matchStarted: true,
        matchPreset: '3v3',
      },
    });
    expect(session.getState().status).toBe('playing');
    expect(session.getState().lobby.matchPreset).toBe('3v3');

    // Before timeout threshold -> stays connected
    now += NET_CONFIG.HOST_TIMEOUT_MS - 100;
    expect(session.checkHeartbeatTimeout()).toBe(false);
    expect(session.getState().status).toBe('playing');

    // Incoming pong refreshes activity timer
    mock.getCallbacks().onMessage({ type: 'pong', sentAt: now - 120 });
    expect(session.getState().pingMs).toBe(120);
    expect(session.getAdaptiveInputDelayTicks(6)).toBe(3);

    // Silence exceeding HOST_TIMEOUT_MS -> clean disconnected transition
    now += NET_CONFIG.HOST_TIMEOUT_MS;
    expect(session.checkHeartbeatTimeout()).toBe(true);
    expect(session.getState().status).toBe('disconnected');

    // leaveRoom resets state and destroys transport
    session.leaveRoom();
    expect(session.getState().status).toBe('idle');
    expect(session.getState().role).toBe('none');
    expect(mock.destroy).toHaveBeenCalledTimes(1);

    session.destroy();
    expect(mock.destroy).toHaveBeenCalledTimes(2);
  });
});
