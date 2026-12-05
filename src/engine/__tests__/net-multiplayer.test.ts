import { describe, expect, it } from 'vitest';
import { stepWorldTick } from '../core/GameState';
import { World } from '../core/World';
import {
  createEmptyInputFrame,
  decodeInputMask,
  encodeInputMask,
  INPUT_BIT_RIGHT,
  INPUT_BIT_SPECIAL,
  INPUT_BIT_UP,
} from '../input/InputManager';
import { NetSession } from '../net/NetSession';
import {
  normalizeRoomCode,
  roomCodeToPeerId,
  type INetTransport,
  type TransportCallbacks,
} from '../net/PeerTransport';
import {
  applyWorldSnapshot,
  captureWorldSnapshot,
  deserializeNetMessage,
  serializeNetMessage,
  type NetMessage,
  type NetWorldSnapshot,
} from '../net/SnapshotSerializer';

class MockTransportPair {
  public hostCallbacks: TransportCallbacks | null = null;
  public guestCallbacks: TransportCallbacks | null = null;

  public readonly hostTransport: INetTransport = {
    host: (roomCode, callbacks) => {
      this.hostCallbacks = callbacks;
      callbacks.onOpen(roomCode);
    },
    join: () => {},
    send: (msg) => {
      const roundTripped = deserializeNetMessage(serializeNetMessage(msg));
      if (roundTripped) this.guestCallbacks?.onMessage(roundTripped);
    },
    destroy: () => {
      this.hostCallbacks = null;
    },
  };

  public readonly guestTransport: INetTransport = {
    host: () => {},
    join: (roomCode, callbacks) => {
      this.guestCallbacks = callbacks;
      callbacks.onOpen(roomCode);
      this.hostCallbacks?.onPeerConnected();
      callbacks.onPeerConnected();
      this.hostCallbacks?.onConnectionKind?.('lan');
      callbacks.onConnectionKind?.('lan');
    },
    send: (msg) => {
      const roundTripped = deserializeNetMessage(serializeNetMessage(msg));
      if (roundTripped) this.hostCallbacks?.onMessage(roundTripped);
    },
    destroy: () => {
      this.guestCallbacks = null;
    },
  };

  public simulateGuestDrop(): void {
    this.hostCallbacks?.onDisconnected('O outro jogador desconectou da sala.');
  }
}

describe('Stage 2 — Multiplayer P2P / LAN Serialization, Bitmasks & NetSession', () => {
  it('serializes and deserializes compact World snapshots with projectiles cleanly', () => {
    const hostWorld = new World({
      arenaId: 'forja_vulcanica',
      p1CharacterId: 'elfo',
      p2CharacterId: 'cavalheiro',
      stocks: 3,
    });

    // Fire Elfo triple shot so projectiles are included in the snapshot
    const p1Fire = { ...createEmptyInputFrame(), specialPressed: true };
    stepWorldTick(hostWorld, [p1Fire, createEmptyInputFrame()]);
    for (let i = 0; i < 12; i++) {
      stepWorldTick(hostWorld, [createEmptyInputFrame(), createEmptyInputFrame()]);
    }
    hostWorld.players[1].combat.damage = 42.5;

    const events = hostWorld.drainEvents();
    const raw = serializeNetMessage({
      type: 'snapshot',
      snapshot: captureWorldSnapshot(hostWorld, events),
    });

    const parsed = deserializeNetMessage(raw);
    expect(parsed?.type).toBe('snapshot');
    expect(deserializeNetMessage('{"bad":true}')).toBeNull();
    expect(deserializeNetMessage('not-json')).toBeNull();

    const guestWorld = new World({
      arenaId: 'forja_vulcanica',
      p1CharacterId: 'elfo',
      p2CharacterId: 'cavalheiro',
      stocks: 3,
    });

    applyWorldSnapshot(guestWorld, (parsed as Extract<NetMessage, { type: 'snapshot' }>).snapshot);

    expect(guestWorld.tick).toBe(hostWorld.tick);
    expect(guestWorld.players[1].combat.damage).toBe(42.5);
    expect(guestWorld.projectiles.length).toBeGreaterThanOrEqual(1);
    expect(guestWorld.projectiles[0]!.shape).toBe('arrow');
  });

  it('round-trips network input bitmasks accurately including special + aim tilt', () => {
    const mask = INPUT_BIT_RIGHT | INPUT_BIT_UP | INPUT_BIT_SPECIAL;
    const frame = decodeInputMask(mask, 0);
    expect(frame.right).toBe(true);
    expect(frame.up).toBe(true);
    expect(frame.jumpPressed).toBe(true);
    expect(frame.specialPressed).toBe(true);
    expect(encodeInputMask(frame)).toBe(mask);

    // Holding the same mask on next tick clears edge triggers
    const heldFrame = decodeInputMask(mask, mask);
    expect(heldFrame.right).toBe(true);
    expect(heldFrame.jumpPressed).toBe(false);
    expect(heldFrame.specialPressed).toBe(false);
  });

  it('normalizes friendly SVC-XXXX room codes and rejects invalid inputs', () => {
    expect(normalizeRoomCode('svc-4821')).toBe('SVC-4821');
    expect(normalizeRoomCode('4821')).toBe('SVC-4821');
    expect(normalizeRoomCode('abc')).toBeNull();
    expect(roomCodeToPeerId('SVC-4821')).toBe('svc-arena-4821');
  });

  it('orchestrates Host-Authoritative lobby sync, match start, input/snapshot flow, RTT, and disconnect', () => {
    const pair = new MockTransportPair();
    let fakeClock = 1000;
    let hostStarted = false;
    let guestStarted = false;
    let lastGuestSnap: NetWorldSnapshot | null = null;

    const host = new NetSession(
      {
        onMatchStart: () => {
          hostStarted = true;
        },
      },
      pair.hostTransport,
      () => {
        fakeClock += 4;
        return fakeClock;
      }
    );

    const guest = new NetSession(
      {
        onMatchStart: () => {
          guestStarted = true;
        },
        onWorldSnapshot: (snap) => {
          lastGuestSnap = snap;
        },
      },
      pair.guestTransport,
      () => {
        fakeClock += 4;
        return fakeClock;
      }
    );

    const code = host.createRoom('SVC-4821');
    expect(code).toBe('SVC-4821');
    expect(host.getState().status).toBe('hosting');

    expect(guest.joinRoom('4821')).toBe(true);
    expect(host.getState().status).toBe('lobby');
    expect(guest.getState().status).toBe('lobby');
    expect(host.getState().connectionKind).toBe('lan');
    expect(host.getState().pingMs).not.toBeNull();

    // Lobby configuration sync
    guest.setGuestChoice({ p2CharacterId: 'mago', guestReady: true });
    host.setHostLobbyConfig({
      arenaId: 'santuario_das_ruinas',
      p1CharacterId: 'samurai',
      stocks: 4,
      hostReady: true,
    });

    expect(guest.getState().lobby.arenaId).toBe('santuario_das_ruinas');
    expect(guest.getState().lobby.p1CharacterId).toBe('samurai');
    expect(guest.getState().lobby.stocks).toBe(4);
    expect(host.getState().lobby.p2CharacterId).toBe('mago');
    expect(host.getState().lobby.guestReady).toBe(true);

    // Start match
    expect(host.startMatch()).toBe(true);
    expect(hostStarted).toBe(true);
    expect(guestStarted).toBe(true);
    expect(host.getState().status).toBe('playing');
    expect(guest.getState().status).toBe('playing');

    // Guest input bitmask -> Host
    guest.sendGuestInput(1, INPUT_BIT_RIGHT | INPUT_BIT_SPECIAL);
    expect(host.getLatestRemoteInputMask()).toBe(INPUT_BIT_RIGHT | INPUT_BIT_SPECIAL);

    // Host snapshot -> Guest
    const world = new World({ arenaId: 'santuario_das_ruinas' });
    host.sendHostSnapshot(captureWorldSnapshot(world, []));
    expect(lastGuestSnap).not.toBeNull();

    // Clean disconnect handling
    pair.simulateGuestDrop();
    expect(host.getState().status).toBe('disconnected');
    expect(host.getState().lobby.matchStarted).toBe(false);

    host.destroy();
    guest.destroy();
  });
});
