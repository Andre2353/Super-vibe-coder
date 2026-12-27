import { BASTILHA_FLUTUANTE, resolveArenaSelection } from '../../data/arenas';
import { DEFAULT_P1_ID, DEFAULT_P2_ID } from '../../data/roster';
import { SeededRng } from '../core/SeededRng';
import { DEFAULT_SEED, DEFAULT_STOCKS } from '../core/World';
import type { ArenaSelectionId, MatchPreset } from '../types';
import {
  generateRoomCode,
  normalizeRoomCode,
  PeerTransport,
  type ConnectionKind,
  type INetTransport,
} from './PeerTransport';
import { computeAdaptiveInputDelayTicks, NET_CONFIG } from './RollbackManager';
import type { NetLobbyState, NetMessage, NetWorldSnapshot } from './SnapshotSerializer';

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
  connectionKind: ConnectionKind;
  pingMs: number | null;
  statusMessage: string;
  lobby: NetLobbyState;
}

export interface NetSessionListeners {
  onStateChange?: (state: NetSessionStateSnapshot) => void;
  onRemoteInput?: (tick: number, mask: number) => void;
  onWorldSnapshot?: (snapshot: NetWorldSnapshot) => void;
  onMatchStart?: (lobby: NetLobbyState) => void;
  onRematch?: () => void;
  onReturnLobby?: () => void;
}

/**
 * Host-Authoritative Multiplayer Session state machine (decoupled from DOM).
 * Accepts an injectable `INetTransport` for deterministic Vitest testing.
 */
export class NetSession {
  private readonly transport: INetTransport;
  private readonly listeners: NetSessionListeners;
  private readonly nowFn: () => number;

  private role: NetRole = 'none';
  private status: NetSessionStatus = 'idle';
  private connectionKind: ConnectionKind = 'unknown';
  private pingMs: number | null = null;
  private statusMessage = 'Escolha criar uma sala ou entrar com o código SVC-XXXX.';
  private pingInterval: ReturnType<typeof setInterval> | null = null;
  private lastRemoteActivityMs: number | null = null;
  private latestRemoteInputMask = 0;

  private lobby: NetLobbyState = {
    roomCode: '',
    arenaId: BASTILHA_FLUTUANTE.id,
    stocks: DEFAULT_STOCKS,
    p1CharacterId: DEFAULT_P1_ID,
    p2CharacterId: DEFAULT_P2_ID,
    hostReady: false,
    guestReady: false,
    matchStarted: false,
    seed: DEFAULT_SEED,
    matchPreset: '1v1',
    dynamicArenas: false,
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
      connectionKind: this.connectionKind,
      pingMs: this.pingMs,
      statusMessage: this.statusMessage,
      lobby: { ...this.lobby },
    };
  }

  public getLatestRemoteInputMask(): number {
    return this.latestRemoteInputMask;
  }

  public getAdaptiveInputDelayTicks(playerCount: number): number {
    return computeAdaptiveInputDelayTicks(this.pingMs, playerCount);
  }

  /**
   * Watchdog check invoked on each ping interval (and callable directly in tests).
   * Transitions silently dropped peers/hosts cleanly to `disconnected` after `HOST_TIMEOUT_MS`.
   */
  public checkHeartbeatTimeout(): boolean {
    if (this.status !== 'lobby' && this.status !== 'playing') {
      return false;
    }
    if (this.lastRemoteActivityMs === null) {
      return false;
    }
    if (this.nowFn() - this.lastRemoteActivityMs >= NET_CONFIG.HOST_TIMEOUT_MS) {
      this.handleDisconnect('Tempo esgotado: conexão com o Host/Peer perdida.');
      return true;
    }
    return false;
  }

  public createRoom(customCode?: string): string {
    this.stopPingLoop();
    const code = customCode ? (normalizeRoomCode(customCode) ?? generateRoomCode()) : generateRoomCode();
    this.role = 'host';
    this.status = 'hosting';
    this.connectionKind = 'unknown';
    this.pingMs = null;
    this.latestRemoteInputMask = 0;
    this.lobby = {
      roomCode: code,
      arenaId: BASTILHA_FLUTUANTE.id,
      stocks: DEFAULT_STOCKS,
      p1CharacterId: DEFAULT_P1_ID,
      p2CharacterId: DEFAULT_P2_ID,
      hostReady: false,
      guestReady: false,
      matchStarted: false,
      seed: (DEFAULT_SEED ^ Number(code.slice(4))) >>> 0,
      matchPreset: '1v1',
      dynamicArenas: false,
    };
    this.statusMessage = `Abrindo sala ${code}...`;
    this.emitState();

    this.transport.host(code, {
      onOpen: (openedCode) => {
        this.lobby.roomCode = openedCode;
        this.statusMessage = `Sala ${openedCode} pronta! Compartilhe o código ou link com o P2.`;
        this.emitState();
      },
      onPeerConnected: () => {
        this.lastRemoteActivityMs = this.nowFn();
        this.status = 'lobby';
        this.statusMessage = 'Jogador 2 conectado! Selecionem os lutadores e marquem Pronto.';
        this.startPingLoop();
        this.broadcastLobbyState();
        this.emitState();
      },
      onMessage: (msg) => this.handleMessage(msg),
      onDisconnected: (reason) => this.handleDisconnect(reason),
      onError: (err) => this.handleError(err),
      onConnectionKind: (kind) => {
        this.connectionKind = kind;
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

    this.stopPingLoop();
    this.role = 'guest';
    this.status = 'joining';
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
      onPeerConnected: () => {
        this.lastRemoteActivityMs = this.nowFn();
        this.status = 'lobby';
        this.statusMessage = `Conectado à sala ${normalized}! Escolha seu lutador e marque Pronto.`;
        this.startPingLoop();
        this.transport.send({
          type: 'guest_choice',
          characterId: this.lobby.p2CharacterId,
          ready: this.lobby.guestReady,
        });
        this.emitState();
      },
      onMessage: (msg) => this.handleMessage(msg),
      onDisconnected: (reason) => this.handleDisconnect(reason),
      onError: (err) => this.handleError(err),
      onConnectionKind: (kind) => {
        this.connectionKind = kind;
        this.emitState();
      },
    });

    return true;
  }

  public setHostLobbyConfig(patch: {
    arenaId?: ArenaSelectionId;
    stocks?: number;
    p1CharacterId?: string;
    hostReady?: boolean;
    matchPreset?: MatchPreset;
    dynamicArenas?: boolean;
  }): void {
    if (this.role !== 'host') return;
    if (patch.arenaId !== undefined) this.lobby.arenaId = patch.arenaId;
    if (patch.stocks !== undefined) this.lobby.stocks = patch.stocks;
    if (patch.p1CharacterId !== undefined) this.lobby.p1CharacterId = patch.p1CharacterId;
    if (patch.hostReady !== undefined) this.lobby.hostReady = patch.hostReady;
    if (patch.matchPreset !== undefined) this.lobby.matchPreset = patch.matchPreset;
    if (patch.dynamicArenas !== undefined) this.lobby.dynamicArenas = patch.dynamicArenas;
    this.broadcastLobbyState();
    this.emitState();
  }

  public setGuestChoice(patch: { p2CharacterId?: string; guestReady?: boolean }): void {
    if (this.role !== 'guest') return;
    if (patch.p2CharacterId !== undefined) this.lobby.p2CharacterId = patch.p2CharacterId;
    if (patch.guestReady !== undefined) this.lobby.guestReady = patch.guestReady;
    this.transport.send({
      type: 'guest_choice',
      characterId: this.lobby.p2CharacterId,
      ready: this.lobby.guestReady,
    });
    this.emitState();
  }

  public startMatch(): boolean {
    if (this.role !== 'host' || this.status !== 'lobby') {
      return false;
    }
    this.lobby.resolvedArenaId = resolveArenaSelection(
      this.lobby.arenaId,
      new SeededRng(this.lobby.seed)
    ).id;
    this.lobby.matchStarted = true;
    this.status = 'playing';
    this.latestRemoteInputMask = 0;
    this.broadcastLobbyState();
    this.emitState();
    this.listeners.onMatchStart?.({ ...this.lobby });
    return true;
  }

  public sendGuestInput(tick: number, mask: number): void {
    if (this.role !== 'guest' || this.status !== 'playing') return;
    this.transport.send({ type: 'input', tick, mask });
  }

  public sendHostSnapshot(snapshot: NetWorldSnapshot): void {
    if (this.role !== 'host' || this.status !== 'playing') return;
    this.transport.send({ type: 'snapshot', snapshot });
  }

  public requestRematch(): void {
    if (this.status !== 'playing') return;
    this.transport.send({ type: 'rematch' });
    if (this.role === 'host') {
      this.listeners.onRematch?.();
    }
  }

  public returnToLobby(): void {
    if (this.status !== 'playing') return;
    this.lobby.matchStarted = false;
    this.lobby.hostReady = false;
    this.lobby.guestReady = false;
    this.status = 'lobby';
    this.transport.send({ type: 'return_lobby' });
    if (this.role === 'host') {
      this.broadcastLobbyState();
    }
    this.emitState();
    this.listeners.onReturnLobby?.();
  }

  public leaveRoom(): void {
    this.stopPingLoop();
    this.lastRemoteActivityMs = null;
    this.transport.destroy();
    this.role = 'none';
    this.status = 'idle';
    this.connectionKind = 'unknown';
    this.pingMs = null;
    this.latestRemoteInputMask = 0;
    this.lobby.roomCode = '';
    this.lobby.matchStarted = false;
    this.lobby.hostReady = false;
    this.lobby.guestReady = false;
    this.statusMessage = 'Você saiu da sala.';
    this.emitState();
  }

  public destroy(): void {
    this.stopPingLoop();
    this.lastRemoteActivityMs = null;
    this.transport.destroy();
  }

  private handleMessage(msg: NetMessage): void {
    this.lastRemoteActivityMs = this.nowFn();
    switch (msg.type) {
      case 'lobby_sync': {
        if (this.role !== 'guest') return;
        const wasPlaying = this.status === 'playing';
        this.lobby = { ...msg.state };
        if (msg.state.matchStarted && !wasPlaying) {
          this.status = 'playing';
          this.emitState();
          this.listeners.onMatchStart?.({ ...this.lobby });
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
        this.lobby.p2CharacterId = msg.characterId;
        this.lobby.guestReady = msg.ready;
        this.broadcastLobbyState();
        this.emitState();
        break;
      }
      case 'input': {
        if (this.role !== 'host') return;
        this.latestRemoteInputMask = msg.mask;
        this.listeners.onRemoteInput?.(msg.tick, msg.mask);
        break;
      }
      case 'snapshot': {
        if (this.role !== 'guest') return;
        this.listeners.onWorldSnapshot?.(msg.snapshot);
        break;
      }
      case 'ping': {
        this.transport.send({ type: 'pong', sentAt: msg.sentAt });
        break;
      }
      case 'pong': {
        const rtt = Math.max(1, Math.round(this.nowFn() - msg.sentAt));
        this.pingMs = rtt;
        this.emitState();
        break;
      }
      case 'rematch': {
        if (this.role === 'host') {
          this.listeners.onRematch?.();
        }
        break;
      }
      case 'return_lobby': {
        this.lobby.matchStarted = false;
        this.lobby.hostReady = false;
        this.lobby.guestReady = false;
        this.status = 'lobby';
        this.emitState();
        this.listeners.onReturnLobby?.();
        break;
      }
    }
  }

  private handleDisconnect(reason: string): void {
    this.stopPingLoop();
    this.lastRemoteActivityMs = null;
    this.lobby.matchStarted = false;
    this.status = 'disconnected';
    this.statusMessage = reason;
    this.emitState();
  }

  private handleError(message: string): void {
    this.stopPingLoop();
    this.lastRemoteActivityMs = null;
    this.status = 'error';
    this.statusMessage = message;
    this.emitState();
  }

  private broadcastLobbyState(): void {
    this.transport.send({ type: 'lobby_sync', state: { ...this.lobby } });
  }

  private startPingLoop(): void {
    this.stopPingLoop();
    this.transport.send({ type: 'ping', sentAt: this.nowFn() });
    this.pingInterval = setInterval(() => {
      if (this.checkHeartbeatTimeout()) return;
      this.transport.send({ type: 'ping', sentAt: this.nowFn() });
    }, NET_CONFIG.PING_INTERVAL_MS);
  }

  private stopPingLoop(): void {
    if (this.pingInterval !== null) {
      clearInterval(this.pingInterval);
      this.pingInterval = null;
    }
  }

  private emitState(): void {
    this.listeners.onStateChange?.(this.getState());
  }
}
