import Peer, { type DataConnection } from 'peerjs';
import {
  deserializeNetMessage,
  serializeNetMessage,
  type NetMessage,
} from './SnapshotSerializer';

export type ConnectionKind = 'unknown' | 'lan' | 'p2p' | 'relay';

export interface TransportCallbacks {
  onOpen: (roomCode: string) => void;
  onPeerConnected: () => void;
  onMessage: (message: NetMessage) => void;
  onDisconnected: (reason: string) => void;
  onError: (message: string) => void;
  onConnectionKind?: (kind: ConnectionKind) => void;
}

export interface INetTransport {
  host(roomCode: string, callbacks: TransportCallbacks): void;
  join(roomCode: string, callbacks: TransportCallbacks): void;
  send(message: NetMessage): void;
  destroy(): void;
}

const PEER_ID_PREFIX = 'svc-arena-';
const JOIN_TIMEOUT_MS = 20000;

export const DEFAULT_RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' },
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
 * WebRTC DataChannel transport powered by PeerJS.
 * Uses reliable JSON DataChannels (universally supported across browsers & PeerJS 1.5+),
 * handles immediate-open race conditions, and reconnects signaling without dropping active P2P.
 */
export class PeerTransport implements INetTransport {
  private peer: Peer | null = null;
  private conn: DataConnection | null = null;
  private joinTimer: ReturnType<typeof setTimeout> | null = null;
  private statsTimer: ReturnType<typeof setTimeout> | null = null;
  private destroyed = false;
  private peerConnected = false;

  public host(roomCode: string, callbacks: TransportCallbacks): void {
    this.cleanup();
    this.destroyed = false;
    this.peerConnected = false;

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
      if (this.conn && this.conn.open) {
        incoming.close();
        return;
      }
      this.attachConnection(incoming, callbacks);
    });

    peer.on('error', (err) => {
      if (this.destroyed) return;
      const errType = (err as { type?: string })?.type ?? '';
      // If signaling server hiccups while P2P DataChannel is already open, don't kill the match
      if (this.peerConnected && (errType === 'network' || errType === 'disconnected')) {
        return;
      }
      callbacks.onError(formatPeerError(err));
    });

    peer.on('disconnected', () => {
      if (this.destroyed) return;
      // Keep active P2P connection alive; attempt quiet signaling reconnect if still waiting in lobby
      if (!this.peerConnected && this.peer && !this.peer.destroyed) {
        try {
          this.peer.reconnect();
        } catch {
          callbacks.onDisconnected('Conexão com o servidor de sinalização perdida.');
        }
      }
    });
  }

  public join(roomCode: string, callbacks: TransportCallbacks): void {
    this.cleanup();
    this.destroyed = false;
    this.peerConnected = false;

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
      if (this.destroyed || this.peerConnected) return;
      callbacks.onError(
        'Tempo esgotado (20s) ao conectar. Confira se o Host está com a sala aberta ou se a rede bloqueia WebRTC.'
      );
      this.cleanup();
    }, JOIN_TIMEOUT_MS);

    peer.on('open', () => {
      if (this.destroyed) return;
      callbacks.onOpen(normalized);
      const connection = peer.connect(targetPeerId, {
        reliable: true,
        serialization: 'json',
      });
      this.attachConnection(connection, callbacks);
    });

    peer.on('error', (err) => {
      if (this.destroyed) return;
      const errType = (err as { type?: string })?.type ?? '';
      if (this.peerConnected && (errType === 'network' || errType === 'disconnected')) {
        return;
      }
      this.clearTimers();
      callbacks.onError(formatPeerError(err));
    });
  }

  public send(message: NetMessage): void {
    if (this.destroyed || !this.conn || !this.conn.open) {
      return;
    }
    try {
      this.conn.send(serializeNetMessage(message));
    } catch {
      // Ignore transient send errors during disconnect teardown
    }
  }

  public destroy(): void {
    this.destroyed = true;
    this.peerConnected = false;
    this.cleanup();
  }

  private attachConnection(conn: DataConnection, callbacks: TransportCallbacks): void {
    this.conn = conn;

    const handleOpen = (): void => {
      if (this.destroyed || this.peerConnected) return;
      this.peerConnected = true;
      this.clearTimers();
      callbacks.onPeerConnected();
      this.probeConnectionKind(conn, callbacks);
    };

    conn.on('open', handleOpen);

    conn.on('data', (raw) => {
      if (this.destroyed) return;
      const msg = deserializeNetMessage(raw);
      if (msg) {
        callbacks.onMessage(msg);
      }
    });

    conn.on('close', () => {
      if (this.destroyed) return;
      this.peerConnected = false;
      this.clearTimers();
      callbacks.onDisconnected('O outro jogador desconectou da sala.');
    });

    conn.on('error', (err) => {
      if (this.destroyed) return;
      this.peerConnected = false;
      this.clearTimers();
      callbacks.onError(formatPeerError(err));
    });

    // Guard against PeerJS race condition where incoming DataConnection is already open
    if (conn.open) {
      handleOpen();
    }
  }

  private probeConnectionKind(conn: DataConnection, callbacks: TransportCallbacks): void {
    if (!callbacks.onConnectionKind) return;
    this.statsTimer = setTimeout(() => {
      if (this.destroyed) return;
      const pc = (conn as unknown as { peerConnection?: RTCPeerConnection }).peerConnection;
      if (!pc || typeof pc.getStats !== 'function') {
        callbacks.onConnectionKind?.('p2p');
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
            callbacks.onConnectionKind?.('lan');
          } else if (candType === 'relay') {
            callbacks.onConnectionKind?.('relay');
          } else {
            callbacks.onConnectionKind?.('p2p');
          }
        })
        .catch(() => {
          callbacks.onConnectionKind?.('p2p');
        });
    }, 800);
  }

  private clearTimers(): void {
    if (this.joinTimer !== null) {
      clearTimeout(this.joinTimer);
      this.joinTimer = null;
    }
    if (this.statsTimer !== null) {
      clearTimeout(this.statsTimer);
      this.statsTimer = null;
    }
  }

  private cleanup(): void {
    this.clearTimers();
    if (this.conn) {
      try {
        this.conn.close();
      } catch {
        // ignore
      }
      this.conn = null;
    }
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
