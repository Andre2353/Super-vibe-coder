import { BASTILHA_FLUTUANTE } from '../../data/arenas';
import { DEFAULT_P1_ID, DEFAULT_P2_ID } from '../../data/roster';
import { DEFAULT_SEED, DEFAULT_STOCKS } from '../core/World';
import type { ArenaId, CpuDifficulty, TeamId } from '../types';
import {
  generateRoomCode,
  normalizeRoomCode,
  PeerTransport,
  type ConnectionKind,
  type INetTransport,
} from './PeerTransport';
import type {
  NetLobbySlot,
  NetLobbyState,
  NetMessage,
  NetWorldSnapshot,
  OnlineMatchMode,
  OnlinePlayerSlot,
} from './SnapshotSerializer';

export type NetRole = 'none' | 'host' | 'guest';

export type NetSessionStatus =
  | 'idle'
  | 'hosting'
  | 'joining'
  | 'lobby'
  | 'playing'
  | 'disconnected'
  | 'error';

export interface NetSessionStateSnapshot {
  role: NetRole;
  status: NetSessionStatus;
  roomCode: string;
  localSlot: OnlinePlayerSlot | null;
  connectedPeers: number;
  connectionKind: ConnectionKind;
  pingMs: number | null;
  statusMessage: string;
  lobby: NetLobbyState;
}

export interface NetSessionListeners {
  onStateChange?: (state: NetSessionStateSnapshot) => void;
  onRemoteInput?: (slot: OnlinePlayerSlot, tick: number, mask: number, edgeMask: number) => void;
  onWorldSnapshot?: (snapshot: NetWorldSnapshot) => void;
  onMatchStart?: (lobby: NetLobbyState) => void;
  onRematch?: () => void;
  onReturnLobby?: () => void;
  onPeerLeftDuringMatch?: (slot: OnlinePlayerSlot) => void;
}

interface RemoteInputBuffer {
  heldMask: number;
  pendingEdgeMask: number;
  lastTick: number;
}

interface PendingReliableSend {
  peerId: string;
  msg: NetMessage;
  retriesLeft: number;
  timer: ReturnType<typeof setTimeout>;
}

const DEFAULT_SLOT_CHARACTERS: readonly [string, string, string, string] = [
  DEFAULT_P1_ID,
  'mago',
  DEFAULT_P2_ID,
  'cavalheiro',
];

const RELIABLE_RETRY_MS = 220;
const RELIABLE_MAX_RETRIES = 6;

function createDefaultSlots(mode: OnlineMatchMode, existing?: readonly NetLobbySlot[]): NetLobbySlot[] {
  if (mode === '1v1') {
    const s1 = existing?.[0];
    const s2 = existing?.find((s) => s.slot > 1 && s.peerId !== null) ?? existing?.[1];
    return [
      {
        slot: 1,
        team: 'blue',
        controlType: 'human',
        peerId: 'host',
        connected: true,
        characterId: s1?.characterId ?? DEFAULT_SLOT_CHARACTERS[0],
        ready: s1?.ready ?? false,
        cpuDifficulty: 'medium',
      },
      {
        slot: 2,
        team: 'red',
        controlType: s2?.peerId ? 'human' : s2?.controlType ?? 'human',
        peerId: s2?.peerId ?? null,
        connected: Boolean(s2?.peerId),
        characterId: s2?.characterId ?? DEFAULT_SLOT_CHARACTERS[2],
        ready: s2?.peerId ? s2.ready : false,
        cpuDifficulty: s2?.cpuDifficulty ?? 'medium',
      },
    ];
  }

  // 2v2: Slot 1 (Blue Host), Slot 2 (Blue), Slot 3 (Red), Slot 4 (Red)
  const s1 = existing?.[0];
  const prevGuest = existing?.find((s) => s.slot === 2 && s.peerId !== null);
  const existing3 = existing?.[2];
  const existing4 = existing?.[3];

  // If upgrading from 1v1 with an existing guest in slot 2, move them to slot 3 (Red) to stay opponent!
  const migratingFrom1v1 = existing && existing.length === 2 && prevGuest;

  return [
    {
      slot: 1,
      team: 'blue',
      controlType: 'human',
      peerId: 'host',
      connected: true,
      characterId: s1?.characterId ?? DEFAULT_SLOT_CHARACTERS[0],
      ready: s1?.ready ?? false,
      cpuDifficulty: 'medium',
    },
    {
      slot: 2,
      team: 'blue',
      controlType: !migratingFrom1v1 && existing?.[1]?.peerId ? 'human' : 'cpu',
      peerId: !migratingFrom1v1 ? (existing?.[1]?.peerId ?? null) : null,
      connected: !migratingFrom1v1 && Boolean(existing?.[1]?.peerId),
      characterId: !migratingFrom1v1
        ? (existing?.[1]?.characterId ?? DEFAULT_SLOT_CHARACTERS[1])
        : DEFAULT_SLOT_CHARACTERS[1],
      ready: !migratingFrom1v1 && existing?.[1]?.peerId ? existing[1].ready : false,
      cpuDifficulty: !migratingFrom1v1 ? (existing?.[1]?.cpuDifficulty ?? 'medium') : 'medium',
    },
    {
      slot: 3,
      team: 'red',
      controlType: migratingFrom1v1
        ? 'human'
        : existing3?.peerId
          ? 'human'
          : existing3?.controlType ?? 'human',
      peerId: migratingFrom1v1 ? prevGuest.peerId : (existing3?.peerId ?? null),
      connected: migratingFrom1v1 ? true : Boolean(existing3?.peerId),
      characterId: migratingFrom1v1
        ? prevGuest.characterId
        : (existing3?.characterId ?? DEFAULT_SLOT_CHARACTERS[2]),
      ready: migratingFrom1v1 ? prevGuest.ready : existing3?.peerId ? existing3.ready : false,
      cpuDifficulty: existing3?.cpuDifficulty ?? 'medium',
    },
    {
      slot: 4,
      team: 'red',
      controlType: existing4?.peerId ? 'human' : existing4?.controlType ?? 'cpu',
      peerId: existing4?.peerId ?? null,
      connected: Boolean(existing4?.peerId),
      characterId: existing4?.characterId ?? DEFAULT_SLOT_CHARACTERS[3],
      ready: existing4?.peerId ? existing4.ready : false,
      cpuDifficulty: existing4?.cpuDifficulty ?? 'medium',
    },
  ];
}

function cloneLobby(lobby: NetLobbyState): NetLobbyState {
  return {
    ...lobby,
    slots: lobby.slots.map((s) => ({ ...s })),
  };
}

/**
 * Host-Authoritative Multi-Peer Session state machine (supports 1v1 and 2v2 up to 4 players).
 * Uses unreliable DataChannels for low-latency gameplay + lightweight seq/ACK for control messages.
 */
export class NetSession {
  private readonly transport: INetTransport;
  private readonly listeners: NetSessionListeners;
  private readonly nowFn: () => number;

  private role: NetRole = 'none';
  private status: NetSessionStatus = 'idle';
  private localSlot: OnlinePlayerSlot | null = null;
  private connectionKind: ConnectionKind = 'unknown';
  private pingMs: number | null = null;
  private statusMessage = 'Escolha criar uma sala (1v1 ou 2v2) ou entrar com o código SVC-XXXX.';
  private pingInterval: ReturnType<typeof setInterval> | null = null;

  private readonly peerSlots = new Map<string, OnlinePlayerSlot>();
  private readonly peerPings = new Map<string, number>();
  private readonly peerKinds = new Map<string, ConnectionKind>();
  private readonly remoteInputs = new Map<OnlinePlayerSlot, RemoteInputBuffer>();

  private nextSeq = 1;
  private readonly pendingReliable = new Map<string, PendingReliableSend>();
  private readonly seenControlSeq = new Map<string, number>();

  private lobby: NetLobbyState = {
    roomCode: '',
    mode: '1v1',
    arenaId: BASTILHA_FLUTUANTE.id,
    stocks: DEFAULT_STOCKS,
    friendlyFire: false,
    slots: createDefaultSlots('1v1'),
    matchStarted: false,
    seed: DEFAULT_SEED,
  };

  constructor(
    listeners: NetSessionListeners = {},
    transport: INetTransport = new PeerTransport(),
    nowFn: () => number = () => Date.now()
  ) {
    this.listeners = listeners;
    this.transport = transport;
    this.nowFn = nowFn;
  }

  public getState(): NetSessionStateSnapshot {
    return {
      role: this.role,
      status: this.status,
      roomCode: this.lobby.roomCode,
      localSlot: this.localSlot,
      connectedPeers: this.peerSlots.size,
      connectionKind: this.connectionKind,
      pingMs: this.pingMs,
      statusMessage: this.statusMessage,
      lobby: cloneLobby(this.lobby),
    };
  }

  public consumeRemoteInput(slot: OnlinePlayerSlot): { mask: number; edgeMask: number } {
    const buf = this.remoteInputs.get(slot);
    if (!buf) {
      return { mask: 0, edgeMask: 0 };
    }
    const result = { mask: buf.heldMask, edgeMask: buf.pendingEdgeMask };
    buf.pendingEdgeMask = 0;
    return result;
  }

  public getLatestRemoteInputMask(slot: OnlinePlayerSlot = 2): number {
    return this.remoteInputs.get(slot)?.heldMask ?? 0;
  }

  public canStartMatch(): boolean {
    if (this.role !== 'host' || (this.status !== 'lobby' && this.status !== 'hosting')) {
      return false;
    }
    const connectedHumans = this.lobby.slots.filter((s) => s.connected && s.peerId !== null);
    if (connectedHumans.length < 2) {
      return false;
    }
    return connectedHumans.every((s) => s.ready);
  }

  public createRoom(customCode?: string, mode: OnlineMatchMode = '1v1'): string {
    this.resetRuntimeMaps();
    const code = customCode ? (normalizeRoomCode(customCode) ?? generateRoomCode()) : generateRoomCode();
    this.role = 'host';
    this.status = 'hosting';
    this.localSlot = 1;
    this.connectionKind = 'unknown';
    this.pingMs = null;
    this.lobby = {
      roomCode: code,
      mode,
      arenaId: BASTILHA_FLUTUANTE.id,
      stocks: DEFAULT_STOCKS,
      friendlyFire: false,
      slots: createDefaultSlots(mode),
      matchStarted: false,
      seed: (DEFAULT_SEED ^ Number(code.slice(4))) >>> 0,
    };
    this.statusMessage = `Abrindo sala ${code} (${mode.toUpperCase()})...`;
    this.emitState();

    this.transport.host(code, {
      onOpen: (openedCode) => {
        this.lobby.roomCode = openedCode;
        this.statusMessage =
          this.lobby.mode === '2v2'
            ? `Sala ${openedCode} (2v2 até 4 jogadores) pronta! Compartilhe o código ou link.`
            : `Sala ${openedCode} pronta! Compartilhe o código ou link com o P2.`;
        this.emitState();
      },
      onPeerConnected: (peerId) => this.handleHostPeerConnected(peerId),
      onMessage: (peerId, msg) => this.handleMessage(peerId, msg),
      onPeerDisconnected: (peerId, reason) => this.handleHostPeerDisconnected(peerId, reason),
      onError: (err) => this.handleError(err),
      onConnectionKind: (peerId, kind) => {
        this.peerKinds.set(peerId, kind);
        this.refreshAggregateConnectionKind();
        this.emitState();
      },
    });

    return code;
  }

  public joinRoom(rawCode: string): boolean {
    const normalized = normalizeRoomCode(rawCode);
    if (!normalized) {
      this.handleError('Código inválido. Digite no formato SVC-1234 ou os 4 dígitos.');
      return false;
    }

    this.resetRuntimeMaps();
    this.role = 'guest';
    this.status = 'joining';
    this.localSlot = null;
    this.connectionKind = 'unknown';
    this.pingMs = null;
    this.lobby.roomCode = normalized;
    this.statusMessage = `Conectando à sala ${normalized}...`;
    this.emitState();

    this.transport.join(normalized, {
      onOpen: () => {
        this.statusMessage = `Sinalizando P2P com a sala ${normalized}...`;
        this.emitState();
      },
      onPeerConnected: (hostPeerId) => {
        this.peerSlots.set(hostPeerId, 1);
        this.status = 'lobby';
        this.statusMessage = `Conectado à sala ${normalized}! Aguardando slot e sincronização...`;
        this.startPingLoop();
        this.emitState();
      },
      onMessage: (peerId, msg) => this.handleMessage(peerId, msg),
      onPeerDisconnected: (_peerId, reason) => this.handleDisconnect(reason),
      onError: (err) => this.handleError(err),
      onConnectionKind: (_peerId, kind) => {
        this.connectionKind = kind;
        this.emitState();
      },
    });

    return true;
  }

  public setHostLobbyConfig(patch: {
    mode?: OnlineMatchMode;
    arenaId?: ArenaId;
    stocks?: number;
    friendlyFire?: boolean;
    p1CharacterId?: string;
    hostReady?: boolean;
  }): void {
    if (this.role !== 'host') return;
    if (patch.mode !== undefined && patch.mode !== this.lobby.mode) {
      this.switchMode(patch.mode);
    }
    if (patch.arenaId !== undefined) this.lobby.arenaId = patch.arenaId;
    if (patch.stocks !== undefined) this.lobby.stocks = patch.stocks;
    if (patch.friendlyFire !== undefined) this.lobby.friendlyFire = patch.friendlyFire;
    if (patch.p1CharacterId !== undefined && this.lobby.slots[0]) {
      this.lobby.slots[0].characterId = patch.p1CharacterId;
    }
    if (patch.hostReady !== undefined && this.lobby.slots[0]) {
      this.lobby.slots[0].ready = patch.hostReady;
    }
    this.broadcastLobbyState();
    this.emitState();
  }

  public setSlotConfig(
    slotNumber: OnlinePlayerSlot,
    patch: {
      characterId?: string;
      team?: TeamId;
      controlType?: 'human' | 'cpu';
      cpuDifficulty?: Exclude<CpuDifficulty, 'off'>;
    }
  ): void {
    if (this.role !== 'host') return;
    const target = this.lobby.slots.find((s) => s.slot === slotNumber);
    if (!target) return;

    if (patch.characterId !== undefined && (!target.connected || target.slot === 1)) {
      target.characterId = patch.characterId;
    }
    if (patch.team !== undefined && this.lobby.mode === '2v2') {
      target.team = patch.team;
    }
    if (patch.controlType !== undefined && !target.connected && target.slot !== 1) {
      target.controlType = patch.controlType;
    }
    if (patch.cpuDifficulty !== undefined) {
      target.cpuDifficulty = patch.cpuDifficulty;
    }

    this.broadcastLobbyState();
    this.emitState();
  }

  public setGuestChoice(patch: {
    characterId?: string;
    ready?: boolean;
    team?: TeamId;
  }): void {
    if (this.role !== 'guest') return;
    const mine = this.localSlot
      ? this.lobby.slots.find((s) => s.slot === this.localSlot)
      : undefined;
    if (mine) {
      if (patch.characterId !== undefined) mine.characterId = patch.characterId;
      if (patch.ready !== undefined) mine.ready = patch.ready;
      if (patch.team !== undefined && this.lobby.mode === '2v2') mine.team = patch.team;
    }
    this.broadcastReliable({
      type: 'guest_choice',
      characterId: patch.characterId,
      ready: patch.ready,
      team: patch.team,
    });
    this.emitState();
  }

  public startMatch(): boolean {
    if (this.role !== 'host' || !this.canStartMatch()) {
      return false;
    }
    // Ensure balanced teams (at least 1 fighter on blue and 1 on red)
    const blueCount = this.lobby.slots.filter((s) => s.team === 'blue').length;
    const redCount = this.lobby.slots.filter((s) => s.team === 'red').length;
    if (blueCount === 0 || redCount === 0) {
      return false;
    }

    this.lobby.matchStarted = true;
    this.status = 'playing';
    this.remoteInputs.clear();
    this.broadcastLobbyState();
    this.emitState();
    this.listeners.onMatchStart?.(cloneLobby(this.lobby));
    return true;
  }

  public sendGuestInput(tick: number, mask: number, edgeMask = 0): void {
    if (this.role !== 'guest' || this.status !== 'playing') return;
    this.transport.broadcast({ type: 'input', tick, mask, edgeMask });
  }

  public sendHostSnapshot(snapshot: NetWorldSnapshot, droppable = false): void {
    if (this.role !== 'host' || this.status !== 'playing') return;
    this.transport.broadcast({ type: 'snapshot', snapshot }, { droppable });
  }

  public requestRematch(): void {
    if (this.status !== 'playing') return;
    this.broadcastReliable({ type: 'rematch' });
    if (this.role === 'host') {
      this.listeners.onRematch?.();
    }
  }

  public returnToLobby(): void {
    if (this.status !== 'playing') return;
    this.lobby.matchStarted = false;
    for (const s of this.lobby.slots) {
      s.ready = false;
    }
    this.status = this.peerSlots.size > 0 || this.role === 'guest' ? 'lobby' : 'hosting';
    this.broadcastReliable({ type: 'return_lobby' });
    if (this.role === 'host') {
      this.broadcastLobbyState();
    }
    this.emitState();
    this.listeners.onReturnLobby?.();
  }

  public leaveRoom(): void {
    this.resetRuntimeMaps();
    this.transport.destroy();
    this.role = 'none';
    this.status = 'idle';
    this.localSlot = null;
    this.connectionKind = 'unknown';
    this.pingMs = null;
    this.lobby.roomCode = '';
    this.lobby.matchStarted = false;
    this.lobby.slots = createDefaultSlots(this.lobby.mode);
    this.statusMessage = 'Você saiu da sala.';
    this.emitState();
  }

  public destroy(): void {
    this.resetRuntimeMaps();
    this.transport.destroy();
  }

  private switchMode(nextMode: OnlineMatchMode): void {
    this.lobby.mode = nextMode;
    if (nextMode === '1v1') {
      // Disconnect any guests beyond the first connected guest
      const keptPeer = this.lobby.slots.find((s) => s.slot > 1 && s.peerId !== null)?.peerId ?? null;
      for (const peerId of [...this.peerSlots.keys()]) {
        if (peerId !== keptPeer) {
          this.peerSlots.delete(peerId);
          this.peerPings.delete(peerId);
          this.peerKinds.delete(peerId);
          this.transport.disconnectPeer(peerId);
        }
      }
      this.lobby.slots = createDefaultSlots('1v1', this.lobby.slots);
      if (keptPeer) {
        this.peerSlots.set(keptPeer, 2);
        this.sendReliable(keptPeer, { type: 'slot_assign', slot: 2 });
      }
    } else {
      this.lobby.slots = createDefaultSlots('2v2', this.lobby.slots);
      // Re-sync peerSlots map and notify any migrated guest of their updated slot
      for (const s of this.lobby.slots) {
        if (s.slot > 1 && s.peerId) {
          this.peerSlots.set(s.peerId, s.slot);
          this.sendReliable(s.peerId, { type: 'slot_assign', slot: s.slot });
        }
      }
    }
  }

  private handleHostPeerConnected(peerId: string): void {
    // Reject if match already in progress or no open slot
    if (this.status === 'playing') {
      this.transport.disconnectPeer(peerId);
      return;
    }

    const openSlot =
      this.lobby.slots.find((s) => s.slot > 1 && s.peerId === null && s.controlType === 'human') ??
      this.lobby.slots.find((s) => s.slot > 1 && s.peerId === null);

    if (!openSlot) {
      this.transport.disconnectPeer(peerId);
      return;
    }

    openSlot.peerId = peerId;
    openSlot.connected = true;
    openSlot.controlType = 'human';
    openSlot.ready = false;
    this.peerSlots.set(peerId, openSlot.slot);
    this.remoteInputs.set(openSlot.slot, { heldMask: 0, pendingEdgeMask: 0, lastTick: 0 });

    if (this.status === 'hosting') {
      this.status = 'lobby';
    }
    const humanCount = this.lobby.slots.filter((s) => s.connected).length;
    this.statusMessage =
      this.lobby.mode === '2v2'
        ? `P${openSlot.slot} entrou! (${humanCount}/4 jogadores conectados)`
        : 'Jogador 2 conectado! Selecionem os lutadores e marquem Pronto.';

    this.startPingLoop();
    this.sendReliable(peerId, { type: 'slot_assign', slot: openSlot.slot });
    this.broadcastLobbyState();
    this.emitState();
  }

  private handleHostPeerDisconnected(peerId: string, reason: string): void {
    const slotNum = this.peerSlots.get(peerId);
    this.peerSlots.delete(peerId);
    this.peerPings.delete(peerId);
    this.peerKinds.delete(peerId);
    this.clearPendingForPeer(peerId);

    if (slotNum !== undefined) {
      this.remoteInputs.delete(slotNum);
      const slot = this.lobby.slots.find((s) => s.slot === slotNum);
      if (slot) {
        slot.peerId = null;
        slot.connected = false;
        slot.ready = false;
        if (this.lobby.mode === '2v2') {
          slot.controlType = 'cpu';
        }
      }
    }

    this.refreshAggregateConnectionKind();
    this.refreshAggregatePing();

    if (this.peerSlots.size === 0) {
      this.stopPingLoop();
      if (this.status === 'playing') {
        this.lobby.matchStarted = false;
        this.status = 'disconnected';
        this.statusMessage = reason;
        this.emitState();
        return;
      }
      this.status = 'hosting';
      this.statusMessage = `Sala ${this.lobby.roomCode} aberta. Aguardando jogadores...`;
      this.emitState();
      return;
    }

    if (this.status === 'playing' && slotNum !== undefined) {
      this.statusMessage = `P${slotNum} desconectou — CPU assumiu o controle.`;
      this.listeners.onPeerLeftDuringMatch?.(slotNum);
      this.broadcastLobbyState();
      this.emitState();
      return;
    }

    this.statusMessage = slotNum ? `P${slotNum} saiu da sala.` : reason;
    this.broadcastLobbyState();
    this.emitState();
  }

  private handleMessage(peerId: string, msg: NetMessage): void {
    if (msg.type !== 'ack' && 'seq' in msg && typeof msg.seq === 'number') {
      this.transport.sendTo(peerId, { type: 'ack', seq: msg.seq });
    }

    switch (msg.type) {
      case 'ack': {
        const key = `${peerId}:${msg.seq}`;
        const pending = this.pendingReliable.get(key);
        if (pending) {
          clearTimeout(pending.timer);
          this.pendingReliable.delete(key);
        }
        break;
      }
      case 'slot_assign': {
        if (this.role !== 'guest') return;
        this.localSlot = msg.slot;
        this.statusMessage = `Conectado à sala ${this.lobby.roomCode} como P${msg.slot}!`;
        this.emitState();
        break;
      }
      case 'lobby_sync': {
        if (this.role !== 'guest') return;
        const wasPlaying = this.status === 'playing';
        this.lobby = cloneLobby(msg.state);
        if (msg.state.matchStarted && !wasPlaying) {
          this.status = 'playing';
          this.emitState();
          this.listeners.onMatchStart?.(cloneLobby(this.lobby));
        } else if (!msg.state.matchStarted && wasPlaying) {
          this.status = 'lobby';
          this.emitState();
          this.listeners.onReturnLobby?.();
        } else {
          this.emitState();
        }
        break;
      }
      case 'guest_choice': {
        if (this.role !== 'host') return;
        const slotNum = this.peerSlots.get(peerId);
        if (!slotNum) return;
        const slot = this.lobby.slots.find((s) => s.slot === slotNum);
        if (!slot) return;
        if (msg.characterId !== undefined) slot.characterId = msg.characterId;
        if (msg.ready !== undefined) slot.ready = msg.ready;
        if (msg.team !== undefined && this.lobby.mode === '2v2') slot.team = msg.team;
        this.broadcastLobbyState();
        this.emitState();
        break;
      }
      case 'input': {
        if (this.role !== 'host') return;
        const slotNum = this.peerSlots.get(peerId);
        if (!slotNum) return;
        let buf = this.remoteInputs.get(slotNum);
        if (!buf) {
          buf = { heldMask: 0, pendingEdgeMask: 0, lastTick: 0 };
          this.remoteInputs.set(slotNum, buf);
        }
        if (msg.tick < buf.lastTick) return;
        const transitionEdges = msg.mask & ~buf.heldMask;
        buf.lastTick = msg.tick;
        buf.heldMask = msg.mask;
        buf.pendingEdgeMask |= (msg.edgeMask ?? 0) | transitionEdges;
        this.listeners.onRemoteInput?.(slotNum, msg.tick, msg.mask, msg.edgeMask ?? transitionEdges);
        break;
      }
      case 'snapshot': {
        if (this.role !== 'guest') return;
        this.listeners.onWorldSnapshot?.(msg.snapshot);
        break;
      }
      case 'ping': {
        this.transport.sendTo(peerId, { type: 'pong', sentAt: msg.sentAt });
        break;
      }
      case 'pong': {
        const rtt = Math.max(1, Math.round(this.nowFn() - msg.sentAt));
        this.peerPings.set(peerId, rtt);
        this.refreshAggregatePing();
        this.emitState();
        break;
      }
      case 'rematch': {
        if (this.isDuplicateSeq(peerId, msg.seq)) return;
        if (this.role === 'host') {
          this.listeners.onRematch?.();
        }
        break;
      }
      case 'return_lobby': {
        if (this.isDuplicateSeq(peerId, msg.seq)) return;
        this.lobby.matchStarted = false;
        for (const s of this.lobby.slots) s.ready = false;
        this.status = 'lobby';
        this.emitState();
        this.listeners.onReturnLobby?.();
        break;
      }
    }
  }

  private isDuplicateSeq(peerId: string, seq?: number): boolean {
    if (seq === undefined) return false;
    const prev = this.seenControlSeq.get(peerId) ?? 0;
    if (seq <= prev) return true;
    this.seenControlSeq.set(peerId, seq);
    return false;
  }

  private handleDisconnect(reason: string): void {
    this.resetRuntimeMaps();
    this.lobby.matchStarted = false;
    this.status = 'disconnected';
    this.statusMessage = reason;
    this.emitState();
  }

  private handleError(message: string): void {
    this.resetRuntimeMaps();
    this.status = 'error';
    this.statusMessage = message;
    this.emitState();
  }

  private broadcastLobbyState(): void {
    this.broadcastReliable({ type: 'lobby_sync', state: cloneLobby(this.lobby) });
  }

  private broadcastReliable(msg: NetMessage): void {
    for (const peerId of this.peerSlots.keys()) {
      this.sendReliable(peerId, msg);
    }
  }

  private sendReliable(peerId: string, msg: NetMessage): void {
    const seq = this.nextSeq++;
    const packet = { ...msg, seq } as NetMessage;
    this.transport.sendTo(peerId, packet);

    const key = `${peerId}:${seq}`;
    const scheduleRetry = (retriesLeft: number): void => {
      const timer = setTimeout(() => {
        if (!this.peerSlots.has(peerId)) {
          this.pendingReliable.delete(key);
          return;
        }
        this.transport.sendTo(peerId, packet);
        if (retriesLeft > 1) {
          scheduleRetry(retriesLeft - 1);
        } else {
          this.pendingReliable.delete(key);
        }
      }, RELIABLE_RETRY_MS);
      this.pendingReliable.set(key, { peerId, msg: packet, retriesLeft, timer });
    };
    scheduleRetry(RELIABLE_MAX_RETRIES);
  }

  private clearPendingForPeer(peerId: string): void {
    for (const [key, entry] of this.pendingReliable) {
      if (entry.peerId === peerId) {
        clearTimeout(entry.timer);
        this.pendingReliable.delete(key);
      }
    }
  }

  private refreshAggregatePing(): void {
    if (this.peerPings.size === 0) {
      this.pingMs = null;
      return;
    }
    let maxPing = 0;
    for (const v of this.peerPings.values()) {
      if (v > maxPing) maxPing = v;
    }
    this.pingMs = maxPing;
  }

  private refreshAggregateConnectionKind(): void {
    if (this.peerKinds.size === 0) {
      this.connectionKind = 'unknown';
      return;
    }
    let worst: ConnectionKind = 'lan';
    for (const kind of this.peerKinds.values()) {
      if (kind === 'relay') {
        worst = 'relay';
        break;
      }
      if (kind === 'p2p') worst = 'p2p';
      if (kind === 'unknown' && worst === 'lan') worst = 'unknown';
    }
    this.connectionKind = worst;
  }

  private startPingLoop(): void {
    if (this.pingInterval !== null) return;
    this.transport.broadcast({ type: 'ping', sentAt: this.nowFn() });
    this.pingInterval = setInterval(() => {
      if (this.peerSlots.size === 0) return;
      this.transport.broadcast({ type: 'ping', sentAt: this.nowFn() });
    }, 1500);
  }

  private stopPingLoop(): void {
    if (this.pingInterval !== null) {
      clearInterval(this.pingInterval);
      this.pingInterval = null;
    }
  }

  private resetRuntimeMaps(): void {
    this.stopPingLoop();
    for (const entry of this.pendingReliable.values()) {
      clearTimeout(entry.timer);
    }
    this.pendingReliable.clear();
    this.seenControlSeq.clear();
    this.peerSlots.clear();
    this.peerPings.clear();
    this.peerKinds.clear();
    this.remoteInputs.clear();
  }

  private emitState(): void {
    this.listeners.onStateChange?.(this.getState());
  }
}
