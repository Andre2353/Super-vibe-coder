import { ARENAS } from '../data/arenas';
import { ROSTER_LIST } from '../data/roster';
import { OnlineGameEngine } from '../engine/core/OnlineGameEngine';
import { NetSession, type NetSessionStateSnapshot } from '../engine/net/NetSession';
import { normalizeRoomCode, type ConnectionKind } from '../engine/net/PeerTransport';
import type { ArenaSelectionId, MatchPreset } from '../engine/types';
import { GameHUD } from '../ui/GameHUD';

function formatConnectionLabel(kind: ConnectionKind): string {
  if (kind === 'lan') return 'Conectado (Rede Local / LAN)';
  if (kind === 'p2p') return 'Conectado (P2P Direto)';
  if (kind === 'relay') return 'Conectado (Relay)';
  return 'Negociando ICE...';
}

export function mountOnlineScreen(
  container: HTMLElement,
  navigate: (path: string) => void
): () => void {
  const cleanups: Array<() => void> = [];
  const matchCleanups: Array<() => void> = [];
  let engine: OnlineGameEngine | null = null;
  let hud: GameHUD | null = null;

  const root = document.createElement('main');
  root.className = 'online-screen';

  // Top bar
  const header = document.createElement('header');
  header.className = 'online-header';
  header.innerHTML = `
    <div class="online-header__brand">
      <span class="game-toolbar__eyebrow">WebRTC P2P • Mesma Rede LAN &amp; Internet</span>
      <strong class="game-toolbar__title">Multiplayer Online</strong>
    </div>
    <div class="online-header__meta">
      <span class="online-pill" data-ref="conn-pill">Offline</span>
      <span class="online-pill" data-ref="ping-pill">Ping: -- ms</span>
      <span class="online-pill" data-ref="delay-pill">Delay: 1f</span>
      <button type="button" class="arcade-btn arcade-btn--ghost arcade-btn--compact" data-action="back-home">Menu</button>
    </div>
  `;

  // Body container (switches cleanly between Lobby view and Match Stage view)
  const lobbyView = document.createElement('section');
  lobbyView.className = 'online-lobby';

  const stageView = document.createElement('section');
  stageView.className = 'online-match';
  stageView.hidden = true;

  root.append(header, lobbyView, stageView);
  container.replaceChildren(root);

  const connPill = header.querySelector<HTMLElement>('[data-ref="conn-pill"]')!;
  const pingPill = header.querySelector<HTMLElement>('[data-ref="ping-pill"]')!;
  const delayPill = header.querySelector<HTMLElement>('[data-ref="delay-pill"]')!;
  const backHomeBtn = header.querySelector<HTMLButtonElement>('[data-action="back-home"]')!;

  const teardownMatch = (): void => {
    for (const fn of matchCleanups) fn();
    matchCleanups.length = 0;
    hud?.destroy();
    hud = null;
    engine?.destroy();
    engine = null;
    stageView.replaceChildren();
    stageView.hidden = true;
    lobbyView.hidden = false;
  };

  const session = new NetSession({
    onStateChange: (state) => {
      syncHeaderPills(state);
      if (state.status !== 'playing') {
        if (engine) teardownMatch();
        renderLobbyState(state);
      }
    },
    onWorldSnapshot: (snap) => {
      engine?.applyRemoteSnapshot(snap);
    },
    onMatchStart: (lobby) => {
      const role = session.getState().role;
      if (role === 'none') return;
      mountMatchStage(role, lobby);
    },
    onRematch: () => {
      engine?.resetMatch(session.getState().lobby);
    },
    onReturnLobby: () => {
      teardownMatch();
      renderLobbyState(session.getState());
    },
  });

  const syncHeaderPills = (state: NetSessionStateSnapshot): void => {
    if (state.status === 'lobby' || state.status === 'playing') {
      connPill.textContent = formatConnectionLabel(state.connectionKind);
      connPill.dataset.ok = 'true';
    } else if (state.status === 'hosting' || state.status === 'joining') {
      connPill.textContent = 'Aguardando Conexão...';
      connPill.dataset.ok = 'pending';
    } else if (state.status === 'error' || state.status === 'disconnected') {
      connPill.textContent = 'Desconectado';
      connPill.dataset.ok = 'err';
    } else {
      connPill.textContent = 'Offline';
      connPill.dataset.ok = 'idle';
    }
    pingPill.textContent = state.pingMs !== null ? `Ping: ${state.pingMs} ms` : 'Ping: -- ms';
    const preset = state.lobby.matchPreset ?? '1v1';
    const playerCount = preset === '3v3' ? 6 : preset === '2v2' ? 4 : 2;
    delayPill.textContent = `Delay: ${session.getAdaptiveInputDelayTicks(playerCount)}f`;
  };

  const mountMatchStage = (role: 'host' | 'guest', lobby: NetSessionStateSnapshot['lobby']): void => {
    teardownMatch();
    lobbyView.hidden = true;
    stageView.hidden = false;

    const bar = document.createElement('div');
    bar.className = 'online-match__bar';
    bar.innerHTML = `
      <span>Sala <strong>${lobby.roomCode}</strong> • Você é <strong>${role === 'host' ? 'P1 (Host)' : 'P2 (Guest)'}</strong> • Controles: <kbd>WASD</kbd>/<kbd>Setas</kbd> Mover • <kbd>F</kbd>/<kbd>J</kbd> Rápido • <kbd>G</kbd>/<kbd>K</kbd> Forte • <kbd>H</kbd>/<kbd>L</kbd> Especial • <kbd>Shift</kbd>/<kbd>Enter</kbd> Esquiva</span>
      <div class="online-match__bar-actions">
        <button type="button" class="arcade-btn arcade-btn--ghost arcade-btn--compact" data-act="debug">F3 Debug</button>
        <button type="button" class="arcade-btn arcade-btn--ghost arcade-btn--compact" data-act="mute">Som: Ativo</button>
        <button type="button" class="arcade-btn arcade-btn--compact" data-act="lobby">Voltar ao Lobby</button>
      </div>
    `;

    const viewport = document.createElement('div');
    viewport.className = 'game-stage';
    const frame = document.createElement('div');
    frame.className = 'game-stage__frame';
    const canvas = document.createElement('canvas');
    canvas.className = 'game-stage__canvas pixel-art';

    hud = new GameHUD(() => {
      engine?.audio.unlock();
      session.requestRematch();
    });

    frame.append(canvas, hud.element);
    viewport.appendChild(frame);
    stageView.append(bar, viewport);

    engine = new OnlineGameEngine({
      canvas,
      role,
      session,
      lobby,
      onHudUpdate: (snap) => hud?.update(snap),
    });

    const unlockAudio = (): void => engine?.audio.unlock();
    window.addEventListener('keydown', unlockAudio, { once: true });
    stageView.addEventListener('pointerdown', unlockAudio, { once: true });
    matchCleanups.push(() => {
      window.removeEventListener('keydown', unlockAudio);
      stageView.removeEventListener('pointerdown', unlockAudio);
    });

    bar.querySelector<HTMLButtonElement>('[data-act="debug"]')?.addEventListener('click', (e) => {
      if (!engine) return;
      engine.setDebugEnabled(!engine.isDebugEnabled());
      (e.currentTarget as HTMLButtonElement).blur();
    });
    bar.querySelector<HTMLButtonElement>('[data-act="mute"]')?.addEventListener('click', (e) => {
      if (!engine) return;
      engine.audio.unlock();
      const muted = engine.audio.toggleMute();
      const btn = e.currentTarget as HTMLButtonElement;
      btn.textContent = muted ? 'Som: Mudo' : 'Som: Ativo';
      btn.blur();
    });
    bar.querySelector<HTMLButtonElement>('[data-act="lobby"]')?.addEventListener('click', () => {
      session.returnToLobby();
    });

    engine.start();
  };

  const urlRoomParam = normalizeRoomCode(
    new URLSearchParams(window.location.search).get('room') ?? ''
  );

  const renderLobbyState = (state: NetSessionStateSnapshot): void => {
    const fighterOpts = (selected: string) =>
      ROSTER_LIST.map(
        (f) => `<option value="${f.characterId}" ${f.characterId === selected ? 'selected' : ''}>${f.displayName} (${f.special.name})</option>`
      ).join('');

    const arenaOpts = [
      `<option value="random" ${state.lobby.arenaId === 'random' ? 'selected' : ''}>Aleatório (Random)</option>`,
      ...ARENAS.map(
        (a) => `<option value="${a.id}" ${a.id === state.lobby.arenaId ? 'selected' : ''}>${a.name}</option>`
      ),
    ].join('');

    const shareUrl = state.roomCode
      ? `${window.location.origin}/online?room=${encodeURIComponent(state.roomCode)}`
      : '';

    if (state.status === 'idle' || state.status === 'error' || state.status === 'disconnected') {
      lobbyView.innerHTML = `
        <div class="online-card online-card--entry">
          <h2>Duelo P2P — Mesma Rede (LAN) ou Internet</h2>
          <p class="online-status" data-kind="${state.status}">${state.statusMessage}</p>

          <div class="online-entry-grid">
            <div class="online-panel">
              <h3>Criar Sala (Host — P1)</h3>
              <p>Gera um código <code>SVC-XXXX</code> e link direto para seu amigo abrir no navegador.</p>
              <button type="button" class="arcade-btn" data-act="create-room">Criar Nova Sala</button>
            </div>

            <div class="online-panel">
              <h3>Entrar em Sala (Guest — P2)</h3>
              <p>Digite o código da sala ou abra o link enviado pelo Host.</p>
              <div class="online-join-row">
                <input type="text" class="online-input" data-ref="room-input" placeholder="SVC-4821" value="${urlRoomParam ?? state.roomCode ?? ''}" maxlength="8" />
                <button type="button" class="arcade-btn" data-act="join-room">Conectar</button>
              </div>
            </div>
          </div>

          <p class="online-hint">
            Dica LAN: duas máquinas na mesma rede Wi-Fi/cabo negociam rota direta via ICE <em>host candidate</em> com latência mínima. Em redes corporativas/escolares, firewalls podem bloquear UDP P2P.
          </p>
        </div>
      `;

      lobbyView.querySelector<HTMLButtonElement>('[data-act="create-room"]')?.addEventListener('click', () => {
        session.createRoom();
      });

      const roomInput = lobbyView.querySelector<HTMLInputElement>('[data-ref="room-input"]');
      lobbyView.querySelector<HTMLButtonElement>('[data-act="join-room"]')?.addEventListener('click', () => {
        session.joinRoom(roomInput?.value ?? '');
      });
      return;
    }

    if (state.status === 'hosting' || state.status === 'joining') {
      lobbyView.innerHTML = `
        <div class="online-card online-card--waiting">
          <h2>${state.role === 'host' ? `Sala ${state.roomCode}` : `Conectando à ${state.roomCode}`}</h2>
          <p class="online-status">${state.statusMessage}</p>
          ${
            state.role === 'host' && state.roomCode
              ? `
            <div class="online-share-box">
              <div class="online-code-badge">${state.roomCode}</div>
              <div class="online-share-actions">
                <button type="button" class="arcade-btn arcade-btn--compact" data-act="copy-code">Copiar Código</button>
                <button type="button" class="arcade-btn arcade-btn--ghost arcade-btn--compact" data-act="copy-link">Copiar Link Direto</button>
              </div>
              <code class="online-share-url">${shareUrl}</code>
            </div>`
              : ''
          }
          <button type="button" class="arcade-btn arcade-btn--ghost" data-act="cancel">Cancelar</button>
        </div>
      `;

      lobbyView.querySelector<HTMLButtonElement>('[data-act="copy-code"]')?.addEventListener('click', (e) => {
        void navigator.clipboard?.writeText(state.roomCode);
        (e.currentTarget as HTMLButtonElement).textContent = 'Código Copiado!';
      });
      lobbyView.querySelector<HTMLButtonElement>('[data-act="copy-link"]')?.addEventListener('click', (e) => {
        void navigator.clipboard?.writeText(shareUrl);
        (e.currentTarget as HTMLButtonElement).textContent = 'Link Copiado!';
      });
      lobbyView.querySelector<HTMLButtonElement>('[data-act="cancel"]')?.addEventListener('click', () => {
        session.leaveRoom();
      });
      return;
    }

    // Connected Lobby (both Host & Guest)
    const isHost = state.role === 'host';
    const bothReady = state.lobby.hostReady && state.lobby.guestReady;

    lobbyView.innerHTML = `
      <div class="online-card online-card--lobby">
        <div class="online-lobby__top">
          <div>
            <h2>Lobby • Sala ${state.roomCode}</h2>
            <p class="online-status">${state.statusMessage}</p>
          </div>
          <button type="button" class="arcade-btn arcade-btn--ghost arcade-btn--compact" data-act="leave">Sair da Sala</button>
        </div>

        <div class="online-lobby__grid">
          <div class="online-panel">
            <h3>P1 (Host) ${isHost ? '— Você' : ''}</h3>
            <select class="online-select" data-ref="p1-fighter" ${isHost ? '' : 'disabled'}>${fighterOpts(state.lobby.p1CharacterId)}</select>
            <div class="online-ready-row">
              <span class="online-ready-tag" data-ready="${state.lobby.hostReady}">${state.lobby.hostReady ? 'PRONTO' : 'Escolhendo...'}</span>
              ${isHost ? `<button type="button" class="arcade-btn arcade-btn--compact" data-act="toggle-host-ready">${state.lobby.hostReady ? 'Cancelar Pronto' : 'Marcar Pronto'}</button>` : ''}
            </div>
          </div>

          <div class="online-panel">
            <h3>P2 (Guest) ${!isHost ? '— Você' : ''}</h3>
            <select class="online-select" data-ref="p2-fighter" ${!isHost ? '' : 'disabled'}>${fighterOpts(state.lobby.p2CharacterId)}</select>
            <div class="online-ready-row">
              <span class="online-ready-tag" data-ready="${state.lobby.guestReady}">${state.lobby.guestReady ? 'PRONTO' : 'Escolhendo...'}</span>
              ${!isHost ? `<button type="button" class="arcade-btn arcade-btn--compact" data-act="toggle-guest-ready">${state.lobby.guestReady ? 'Cancelar Pronto' : 'Marcar Pronto'}</button>` : ''}
            </div>
          </div>
        </div>

        <div class="online-panel online-panel--arena">
          <label class="online-field">
            <span>Modo (Host)</span>
            <select class="online-select" data-ref="preset-select" ${isHost ? '' : 'disabled'}>
              ${(['1v1', '2v2', '3v3'] as MatchPreset[]).map((m) => `<option value="${m}" ${m === (state.lobby.matchPreset ?? '1v1') ? 'selected' : ''}>${m}</option>`).join('')}
            </select>
          </label>
          <label class="online-field">
            <span>Arena (Host)</span>
            <select class="online-select" data-ref="arena-select" ${isHost ? '' : 'disabled'}>${arenaOpts}</select>
          </label>
          <label class="online-field">
            <span>Stocks</span>
            <select class="online-select" data-ref="stocks-select" ${isHost ? '' : 'disabled'}>
              ${[1, 2, 3, 4, 5].map((n) => `<option value="${n}" ${n === state.lobby.stocks ? 'selected' : ''}>${n} Stock${n > 1 ? 's' : ''}</option>`).join('')}
            </select>
          </label>
          <label class="online-field">
            <span>Arenas Dinâmicas</span>
            <select class="online-select" data-ref="dynamic-select" ${isHost ? '' : 'disabled'}>
              <option value="off" ${state.lobby.dynamicArenas ? '' : 'selected'}>OFF (Competitivo)</option>
              <option value="on" ${state.lobby.dynamicArenas ? 'selected' : ''}>ON (Hazards + Power-Ups)</option>
            </select>
          </label>
          ${
            isHost
              ? `<button type="button" class="arcade-btn" data-act="start-match" ${bothReady ? '' : 'disabled'}>Iniciar Duelo</button>`
              : `<span class="online-wait-host">${bothReady ? 'Aguardando Host iniciar...' : 'Ambos precisam marcar Pronto'}</span>`
          }
        </div>
      </div>
    `;

    lobbyView.querySelector<HTMLButtonElement>('[data-act="leave"]')?.addEventListener('click', () => {
      session.leaveRoom();
    });
    lobbyView.querySelector<HTMLSelectElement>('[data-ref="p1-fighter"]')?.addEventListener('change', (e) => {
      session.setHostLobbyConfig({ p1CharacterId: (e.currentTarget as HTMLSelectElement).value });
    });
    lobbyView.querySelector<HTMLSelectElement>('[data-ref="p2-fighter"]')?.addEventListener('change', (e) => {
      session.setGuestChoice({ p2CharacterId: (e.currentTarget as HTMLSelectElement).value });
    });
    lobbyView.querySelector<HTMLSelectElement>('[data-ref="preset-select"]')?.addEventListener('change', (e) => {
      session.setHostLobbyConfig({ matchPreset: (e.currentTarget as HTMLSelectElement).value as MatchPreset });
    });
    lobbyView.querySelector<HTMLSelectElement>('[data-ref="arena-select"]')?.addEventListener('change', (e) => {
      session.setHostLobbyConfig({ arenaId: (e.currentTarget as HTMLSelectElement).value as ArenaSelectionId });
    });
    lobbyView.querySelector<HTMLSelectElement>('[data-ref="stocks-select"]')?.addEventListener('change', (e) => {
      session.setHostLobbyConfig({ stocks: Number((e.currentTarget as HTMLSelectElement).value) });
    });
    lobbyView.querySelector<HTMLSelectElement>('[data-ref="dynamic-select"]')?.addEventListener('change', (e) => {
      session.setHostLobbyConfig({ dynamicArenas: (e.currentTarget as HTMLSelectElement).value === 'on' });
    });
    lobbyView.querySelector<HTMLButtonElement>('[data-act="toggle-host-ready"]')?.addEventListener('click', () => {
      session.setHostLobbyConfig({ hostReady: !state.lobby.hostReady });
    });
    lobbyView.querySelector<HTMLButtonElement>('[data-act="toggle-guest-ready"]')?.addEventListener('click', () => {
      session.setGuestChoice({ guestReady: !state.lobby.guestReady });
    });
    lobbyView.querySelector<HTMLButtonElement>('[data-act="start-match"]')?.addEventListener('click', () => {
      session.startMatch();
    });
  };

  const handleBackHome = (): void => navigate('/');
  backHomeBtn.addEventListener('click', handleBackHome);
  cleanups.push(() => backHomeBtn.removeEventListener('click', handleBackHome));

  renderLobbyState(session.getState());

  return () => {
    for (const fn of cleanups) fn();
    teardownMatch();
    session.destroy();
  };
}
