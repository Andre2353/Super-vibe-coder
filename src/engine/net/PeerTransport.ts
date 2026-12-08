import Peer, { type DataConnection } from 'peerjs';
import { deserializeNetMessage, type NetMessage } from './SnapshotSerializer';

export type ConnectionKind = 'unknown' | 'lan' | 'p2p' | 'relay';

export interface SendOptions {
  /**
   * When true, skips sending if the underlying WebRTC DataChannel send buffer is congested.
   * Prevents multi-second lag spirals during transient internet packet loss.
   */
  droppable?: boolean;
}

export interface TransportCallbacks {
  onOpen: (roomCode: string) => void;
  onPeerConnected: (peerId: string) => void;
  onMessage: (peerId: string, message: NetMessage) => void;
  onPeerDisconnected: (peerId: string, reason: string) => void;
  onError: (message: string) => void;
  onConnectionKind?: (peerId: string, kind: ConnectionKind) => void;
}

export interface INetTransport {
  host(roomCode: string, callbacks: TransportCallbacks): void;
  join(roomCode: string, callbacks: TransportCallbacks): void;
  sendTo(peerId: string, message: NetMessage, options?: SendOptions): void;
  broadcast(message: NetMessage, options?: SendOptions): void;
  disconnectPeer(peerId: string): void;
  destroy(): void;
}

const PEER_ID_PREFIX = 'svc-arena-';
const JOIN_TIMEOUT_MS = 20000;
const MAX_REMOTE_PEERS = 3; // Host + up to 3 Guests = 4 players max
const MAX_DROPPABLE_BUFFERED_BYTES = 24 * 1024;

export const DEFAULT_RTC_CONFIG: RTCConfiguration = {
  iceCandidatePoolSize: 4,
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun.cloudflare.com:3478' },
    { urls: 'stun:global.stun.twilio.com:3478' },
  ],
};

export function generateRoomCode(): string {
  const randomDigits = Math.floor(1000 + Math.random() * 9000);
  return `SVC-${randomDigits}`;
}

export function normalizeRoomCode(raw: string): string | null {
  const cleaned = raw.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
  const digitsMatch = cleaned.match(/(\d{4})$/);
  if (!digitsMatch) {
    return null;
  }
  return `SVC-${digitsMatch[1]!}`;
}

export function roomCodeToPeerId(roomCode: string): string {
  const normalized = normalizeRoomCode(roomCode);
  const suffix = normalized ? normalized.slice(4) : roomCode.replace(/[^a-zA-Z0-9]/g, '');
  return `${PEER_ID_PREFIX}${suffix}`;
}

/**
 * Multi-peer WebRTC DataChannel transport powered by PeerJS.
 * - Star topology: Host accepts up to 3 simultaneous remote guests (4 players total).
 * - Uses unreliable, unordered DataChannels (`reliable: false`) to eliminate TCP-style
 *   head-of-line blocking over internet connections (Vercel).
 * - Sends plain objects directly over PeerJS JSON serialization (no double JSON.stringify).
 * - Applies `bufferedAmount` backpressure on droppable snapshots so latency never spirals.
 */
export class PeerTransport implements INetTransport {
  private peer: Peer | null = null;
  private readonly conns = new Map<string, DataConnection>();
  private readonly openPeers = new Set<string>();
  private joinTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly statsTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private destroyed = false;
  private isHostMode = false;

  public host(roomCode: string, callbacks: TransportCallbacks): void {
    this.cleanup();
    this.destroyed = false;
    this.isHostMode = true;

    const peerId = roomCodeToPeerId(roomCode);
    const peer = new Peer(peerId, {
      config: DEFAULT_RTC_CONFIG,
      debug: 1,
    });
    this.peer = peer;

    peer.on('open', () => {
      if (this.destroyed) return;
      callbacks.onOpen(roomCode);
    });

    peer.on('connection', (incoming) => {
      if (this.destroyed) return;
      const remoteId = incoming.peer;
      if (!this.conns.has(remoteId) && this.conns.size >= MAX_REMOTE_PEERS) {
        try {
          incoming.close();
        } catch {
          // ignore
        }
        return;
      }
      this.attachConnection(incoming, callbacks);
    });

    peer.on('error', (err) => {
      if (this.destroyed) return;
      const errType = (err as { type?: string })?.type ?? '';
      // Keep active P2P matches alive if PeerJS signaling server hiccups
      if (this.openPeers.size > 0 && (errType === 'network' || errType === 'disconnected')) {
        return;
      }
      callbacks.onError(formatPeerError(err));
    });

    peer.on('disconnected', () => {
      if (this.destroyed) return;
      // Quietly reconnect to signaling server so new players (P2/P3/P4) can still join
      if (this.peer && !this.peer.destroyed) {
        try {
          this.peer.reconnect();
        } catch {
          if (this.openPeers.size === 0) {
            callbacks.onError('Conexão com o servidor de sinalização perdida.');
          }
        }
      }
    });
  }

  public join(roomCode: string, callbacks: TransportCallbacks): void {
    this.cleanup();
    this.destroyed = false;
    this.isHostMode = false;

    const normalized = normalizeRoomCode(roomCode);
    if (!normalized) {
      callbacks.onError('Código de sala inválido. Use o formato SVC-1234 (4 dígitos).');
      return;
    }

    const targetPeerId = roomCodeToPeerId(normalized);
    const peer = new Peer({
      config: DEFAULT_RTC_CONFIG,
      debug: 1,
    });
    this.peer = peer;

    this.joinTimer = setTimeout(() => {
      if (this.destroyed || this.openPeers.size > 0) return;
      callbacks.onError(
        'Tempo esgotado (20s) ao conectar. Confira se o Host está com a sala aberta ou se a rede bloqueia WebRTC.'
      );
      this.cleanup();
    }, JOIN_TIMEOUT_MS);

    peer.on('open', () => {
      if (this.destroyed) return;
      callbacks.onOpen(normalized);
      // Unreliable/unordered channel avoids TCP head-of-line blocking on internet links;
      // control messages use lightweight seq+ACK reliability in NetSession.
      const connection = peer.connect(targetPeerId, {
        reliable: false,
        serialization: 'json',
      });
      this.attachConnection(connection, callbacks);
    });

    peer.on('error', (err) => {
      if (this.destroyed) return;
      const errType = (err as { type?: string })?.type ?? '';
      if (this.openPeers.size > 0 && (errType === 'network' || errType === 'disconnected')) {
        return;
      }
      this.clearJoinTimer();
      callbacks.onError(formatPeerError(err));
    });
  }

  public sendTo(peerId: string, message: NetMessage, options?: SendOptions): void {
    if (this.destroyed) return;
    const conn = this.conns.get(peerId);
    if (!conn || !conn.open) return;
    this.sendOverConnection(conn, message, options);
  }

  public broadcast(message: NetMessage, options?: SendOptions): void {
    if (this.destroyed) return;
    for (const conn of this.conns.values()) {
      if (conn.open) {
        this.sendOverConnection(conn, message, options);
      }
    }
  }

  public disconnectPeer(peerId: string): void {
    const conn = this.conns.get(peerId);
    if (!conn) return;
    this.clearStatsTimer(peerId);
    this.conns.delete(peerId);
    this.openPeers.delete(peerId);
    try {
      conn.close();
    } catch {
      // ignore
    }
  }

  public destroy(): void {
    this.destroyed = true;
    this.cleanup();
  }

  private sendOverConnection(
    conn: DataConnection,
    message: NetMessage,
    options?: SendOptions
  ): void {
    if (options?.droppable) {
      const dc = (conn as unknown as { dataChannel?: RTCDataChannel }).dataChannel;
      if (dc && dc.bufferedAmount > MAX_DROPPABLE_BUFFERED_BYTES) {
        return;
      }
    }
    try {
      // Pass object directly: PeerJS `serialization: 'json'` serializes it once (no double-stringify)
      conn.send(message);
    } catch {
      // Ignore transient send errors during disconnect teardown
    }
  }

  private attachConnection(conn: DataConnection, callbacks: TransportCallbacks): void {
    const remoteId = conn.peer;
    this.conns.set(remoteId, conn);

    const handleOpen = (): void => {
      if (this.destroyed || this.openPeers.has(remoteId)) return;
      this.openPeers.add(remoteId);
      this.clearJoinTimer();
      callbacks.onPeerConnected(remoteId);
      this.probeConnectionKind(remoteId, conn, callbacks);
    };

    conn.on('open', handleOpen);

    conn.on('data', (raw) => {
      if (this.destroyed) return;
      const msg = deserializeNetMessage(raw);
      if (msg) {
        callbacks.onMessage(remoteId, msg);
      }
    });

    conn.on('close', () => {
      if (this.destroyed) return;
      const wasOpen = this.openPeers.delete(remoteId);
      this.conns.delete(remoteId);
      this.clearStatsTimer(remoteId);
      if (wasOpen || !this.isHostMode) {
        this.clearJoinTimer();
        callbacks.onPeerDisconnected(
          remoteId,
          this.isHostMode
            ? 'Um jogador desconectou da sala.'
            : 'Conexão com o Host encerrada.'
        );
      }
    });

    conn.on('error', (err) => {
      if (this.destroyed) return;
      const wasOpen = this.openPeers.delete(remoteId);
      this.conns.delete(remoteId);
      this.clearStatsTimer(remoteId);
      if (!this.isHostMode) {
        this.clearJoinTimer();
        callbacks.onError(formatPeerError(err));
      } else if (wasOpen) {
        callbacks.onPeerDisconnected(remoteId, 'Um jogador perdeu conexão.');
      }
    });

    if (conn.open) {
      handleOpen();
    }
  }

  private probeConnectionKind(
    peerId: string,
    conn: DataConnection,
    callbacks: TransportCallbacks
  ): void {
    if (!callbacks.onConnectionKind) return;
    this.clearStatsTimer(peerId);
    const timer = setTimeout(() => {
      this.statsTimers.delete(peerId);
      if (this.destroyed || !this.openPeers.has(peerId)) return;
      const pc = (conn as unknown as { peerConnection?: RTCPeerConnection }).peerConnection;
      if (!pc || typeof pc.getStats !== 'function') {
        callbacks.onConnectionKind?.(peerId, 'p2p');
        return;
      }

      void pc
        .getStats()
        .then((stats) => {
          let activeLocalId: string | null = null;
          const candidates = new Map<string, string>();
          stats.forEach((report) => {
            if (report.type === 'candidate-pair' && report.state === 'succeeded' && report.nominated) {
              activeLocalId = report.localCandidateId as string;
            }
            if (report.type === 'local-candidate' && typeof report.candidateType === 'string') {
              candidates.set(report.id, report.candidateType);
            }
          });
          const candType = activeLocalId ? candidates.get(activeLocalId) : undefined;
          if (candType === 'host') {
            callbacks.onConnectionKind?.(peerId, 'lan');
          } else if (candType === 'relay') {
            callbacks.onConnectionKind?.(peerId, 'relay');
          } else {
            callbacks.onConnectionKind?.(peerId, 'p2p');
          }
        })
        .catch(() => {
          callbacks.onConnectionKind?.(peerId, 'p2p');
        });
    }, 800);
    this.statsTimers.set(peerId, timer);
  }

  private clearJoinTimer(): void {
    if (this.joinTimer !== null) {
      clearTimeout(this.joinTimer);
      this.joinTimer = null;
    }
  }

  private clearStatsTimer(peerId: string): void {
    const t = this.statsTimers.get(peerId);
    if (t !== undefined) {
      clearTimeout(t);
      this.statsTimers.delete(peerId);
    }
  }

  private cleanup(): void {
    this.clearJoinTimer();
    for (const timer of this.statsTimers.values()) {
      clearTimeout(timer);
    }
    this.statsTimers.clear();
    for (const conn of this.conns.values()) {
      try {
        conn.close();
      } catch {
        // ignore
      }
    }
    this.conns.clear();
    this.openPeers.clear();
    if (this.peer) {
      try {
        this.peer.destroy();
      } catch {
        // ignore
      }
      this.peer = null;
    }
  }
}

function formatPeerError(err: unknown): string {
  const type = (err as { type?: string })?.type ?? '';
  if (type === 'peer-unavailable') {
    return 'Sala não encontrada. Confira se o Host ainda está na sala e se o código SVC-XXXX está correto.';
  }
  if (type === 'unavailable-id') {
    return 'Este código de sala já está em uso. Clique em Criar Nova Sala novamente.';
  }
  if (type === 'network' || type === 'server-error' || type === 'socket-error') {
    return 'Falha na sinalização PeerJS. Verifique sua internet ou se o firewall bloqueia WebRTC/UDP.';
  }
  return `Erro WebRTC (${type || 'desconhecido'}). Tente reconectar.`;
}
