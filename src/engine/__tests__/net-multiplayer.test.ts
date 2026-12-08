import { describe, expect, it } from 'vitest';
import { stepWorldTick } from '../core/GameState';
import { World } from '../core/World';
import {
  createEmptyInputFrame,
  decodeInputMask,
  encodeInputMask,
  INPUT_BIT_QUICK,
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
  buildFighterConfigsFromLobby,
  captureWorldSnapshot,
  deserializeNetMessage,
  serializeNetMessage,
  type NetMessage,
  type NetWorldSnapshot,
  type OnlinePlayerSlot,
} from '../net/SnapshotSerializer';

class MockMultiPeerHub {
  public hostCallbacks: TransportCallbacks | null = null;
  public readonly guestCallbacks = new Map<string, TransportCallbacks>();

  public readonly hostTransport: INetTransport = {
    host: (roomCode, callbacks) => {
      this.hostCallbacks = callbacks;
      callbacks.onOpen(roomCode);
    },
    join: () => {},
    sendTo: (peerId, msg) => {
      const roundTripped = deserializeNetMessage(serializeNetMessage(msg));
      if (roundTripped) this.guestCallbacks.get(peerId)?.onMessage('host', roundTripped);
    },
    broadcast: (msg) => {
      const roundTripped = deserializeNetMessage(serializeNetMessage(msg));
      if (!roundTripped) return;
      for (const cb of this.guestCallbacks.values()) {
        cb.onMessage('host', roundTripped);
      }
    },
    disconnectPeer: (peerId) => {
      const cb = this.guestCallbacks.get(peerId);
      this.guestCallbacks.delete(peerId);
      cb?.onPeerDisconnected('host', 'Desconectado pelo Host.');
    },
    destroy: () => {
      this.hostCallbacks = null;
      this.guestCallbacks.clear();
    },
  };

  public createGuestTransport(peerId: string): INetTransport {
    return {
      host: () => {},
      join: (roomCode, callbacks) => {
        this.guestCallbacks.set(peerId, callbacks);
        callbacks.onOpen(roomCode);
        callbacks.onPeerConnected('host');
        this.hostCallbacks?.onPeerConnected(peerId);
        this.hostCallbacks?.onConnectionKind?.(peerId, 'lan');
        callbacks.onConnectionKind?.('host', 'lan');
      },
      sendTo: (_target, msg) => {
        const roundTripped = deserializeNetMessage(serializeNetMessage(msg));
        if (roundTripped) this.hostCallbacks?.onMessage(peerId, roundTripped);
      },
      broadcast: (msg) => {
        const roundTripped = deserializeNetMessage(serializeNetMessage(msg));
        if (roundTripped) this.hostCallbacks?.onMessage(peerId, roundTripped);
      },
      disconnectPeer: () => {},
      destroy: () => {
        this.guestCallbacks.delete(peerId);
      },
    };
  }

  public simulateGuestDrop(peerId: string): void {
    this.guestCallbacks.delete(peerId);
    this.hostCallbacks?.onPeerDisconnected(peerId, 'Um jogador desconectou da sala.');
  }
}

describe('Stage 2 — Multiplayer P2P / LAN Serialization, 4P Rooms & Low-Lag Inputs', () => {
  it('serializes and deserializes compact World snapshots with projectiles cleanly', () => {
    const hostWorld = new World({
      arenaId: 'forja_vulcanica',
      p1CharacterId: 'elfo',
      p2CharacterId: 'cavalheiro',
      stocks: 3,
    });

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

  it('orchestrates 1v1 lobby sync, match start, edge-latched input, snapshot flow, and disconnect', () => {
    const hub = new MockMultiPeerHub();
    let fakeClock = 1000;
    let hostStarted = false;
    let guestStarted = false;
    let lastGuestSnap: NetWorldSnapshot | null = null;

    const host = new NetSession(
      { onMatchStart: () => { hostStarted = true; } },
      hub.hostTransport,
      () => { fakeClock += 4; return fakeClock; }
    );

    const guest = new NetSession(
      {
        onMatchStart: () => { guestStarted = true; },
        onWorldSnapshot: (snap) => { lastGuestSnap = snap; },
      },
      hub.createGuestTransport('guest-1'),
      () => { fakeClock += 4; return fakeClock; }
    );

    const code = host.createRoom('SVC-4821', '1v1');
    expect(code).toBe('SVC-4821');
    expect(host.getState().status).toBe('hosting');

    expect(guest.joinRoom('4821')).toBe(true);
    expect(host.getState().status).toBe('lobby');
    expect(guest.getState().status).toBe('lobby');
    expect(guest.getState().localSlot).toBe(2);
    expect(host.getState().connectionKind).toBe('lan');
    expect(host.getState().pingMs).not.toBeNull();

    guest.setGuestChoice({ characterId: 'mago', ready: true });
    host.setHostLobbyConfig({
      arenaId: 'santuario_das_ruinas',
      p1CharacterId: 'samurai',
      stocks: 4,
      hostReady: true,
    });

    expect(guest.getState().lobby.arenaId).toBe('santuario_das_ruinas');
    expect(guest.getState().lobby.slots[0]!.characterId).toBe('samurai');
    expect(guest.getState().lobby.stocks).toBe(4);
    expect(host.getState().lobby.slots[1]!.characterId).toBe('mago');
    expect(host.getState().lobby.slots[1]!.ready).toBe(true);

    expect(host.startMatch()).toBe(true);
    expect(hostStarted).toBe(true);
    expect(guestStarted).toBe(true);

    // Two rapid guest packets arriving before Host consumes tick must OR-latch both edge presses!
    guest.sendGuestInput(1, INPUT_BIT_RIGHT | INPUT_BIT_QUICK, INPUT_BIT_QUICK);
    guest.sendGuestInput(2, INPUT_BIT_RIGHT | INPUT_BIT_SPECIAL, INPUT_BIT_SPECIAL);
    const consumed = host.consumeRemoteInput(2);
    expect(consumed.mask).toBe(INPUT_BIT_RIGHT | INPUT_BIT_SPECIAL);
    expect((consumed.edgeMask & INPUT_BIT_QUICK) !== 0).toBe(true);
    expect((consumed.edgeMask & INPUT_BIT_SPECIAL) !== 0).toBe(true);

    const world = new World({ arenaId: 'santuario_das_ruinas' });
    host.sendHostSnapshot(captureWorldSnapshot(world, []));
    expect(lastGuestSnap).not.toBeNull();

    hub.simulateGuestDrop('guest-1');
    expect(host.getState().status).toBe('disconnected');
    expect(host.getState().lobby.matchStarted).toBe(false);

    host.destroy();
    guest.destroy();
  });

  it('supports 4-player 2v2 rooms (Host + 3 Guests), 4P snapshots, and graceful mid-match drop to CPU', () => {
    const hub = new MockMultiPeerHub();
    const droppedSlots: OnlinePlayerSlot[] = [];
    const guestSnaps: Record<string, NetWorldSnapshot | null> = { g2: null, g3: null, g4: null };

    const host = new NetSession(
      {
        onPeerLeftDuringMatch: (slot) => droppedSlots.push(slot),
      },
      hub.hostTransport
    );

    const g1 = new NetSession(
      { onWorldSnapshot: (s) => { guestSnaps.g2 = s; } },
      hub.createGuestTransport('peer-a')
    );
    const g2 = new NetSession(
      { onWorldSnapshot: (s) => { guestSnaps.g3 = s; } },
      hub.createGuestTransport('peer-b')
    );
    const g3 = new NetSession(
      { onWorldSnapshot: (s) => { guestSnaps.g4 = s; } },
      hub.createGuestTransport('peer-c')
    );

    host.createRoom('SVC-9004', '2v2');
    expect(host.getState().lobby.slots).toHaveLength(4);

    // 3 guests join the 2v2 room (total 4 human players!)
    expect(g1.joinRoom('9004')).toBe(true);
    expect(g2.joinRoom('9004')).toBe(true);
    expect(g3.joinRoom('9004')).toBe(true);

    // First guest takes Red (slot 3) to balance vs Host (slot 1 Blue); next take slot 2 & 4
    expect(g1.getState().localSlot).toBe(3);
    expect(g2.getState().localSlot).toBe(2);
    expect(g3.getState().localSlot).toBe(4);
    expect(host.getState().connectedPeers).toBe(3);

    // Everyone marks ready and picks fighters
    host.setHostLobbyConfig({ p1CharacterId: 'guerreiro', hostReady: true });
    g1.setGuestChoice({ characterId: 'samurai', ready: true });
    g2.setGuestChoice({ characterId: 'mago', ready: true });
    g3.setGuestChoice({ characterId: 'elfo', ready: true });

    expect(host.canStartMatch()).toBe(true);
    expect(host.startMatch()).toBe(true);
    expect(g1.getState().status).toBe('playing');
    expect(g2.getState().status).toBe('playing');
    expect(g3.getState().status).toBe('playing');

    // Build 4-player World from lobby and stream snapshot to all 3 guests
    const fighters = buildFighterConfigsFromLobby(host.getState().lobby);
    expect(fighters).toHaveLength(4);
    expect(fighters.every((f) => f.controlType === 'human')).toBe(true);

    const hostWorld = new World({ fighters, arenaId: 'bastilha_flutuante', stocks: 3 });
    hostWorld.players[3]!.combat.damage = 77;
    host.sendHostSnapshot(captureWorldSnapshot(hostWorld, []));

    expect(guestSnaps.g2?.players).toHaveLength(4);
    expect(guestSnaps.g3?.players).toHaveLength(4);
    expect(guestSnaps.g4?.players[3]?.d).toBe(77);

    // Apply 4P snapshot to a guest World cleanly
    const guestWorld = new World({ fighters, arenaId: 'bastilha_flutuante', stocks: 3 });
    applyWorldSnapshot(guestWorld, guestSnaps.g4!);
    expect(guestWorld.players[3]!.combat.damage).toBe(77);

    // If 1 guest disconnects mid-match, Host keeps match alive and hands that slot to CPU!
    hub.simulateGuestDrop('peer-c');
    expect(host.getState().status).toBe('playing');
    expect(droppedSlots).toEqual([4]);
    expect(host.getState().lobby.slots[3]!.controlType).toBe('cpu');

    host.destroy();
    g1.destroy();
    g2.destroy();
    g3.destroy();
  });
});
