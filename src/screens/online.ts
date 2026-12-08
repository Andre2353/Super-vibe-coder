import { ARENAS } from '../data/arenas';
import { ROSTER_LIST } from '../data/roster';
import { OnlineGameEngine } from '../engine/core/OnlineGameEngine';
import { NetSession, type NetSessionStateSnapshot } from '../engine/net/NetSession';
import { normalizeRoomCode, type ConnectionKind } from '../engine/net/PeerTransport';
import type {
  NetLobbySlot,
  OnlineMatchMode,
  OnlinePlayerSlot,
} from '../engine/net/SnapshotSerializer';
import type { ArenaId, CpuDifficulty, TeamId } from '../engine/types';
import { GameHUD } from '../ui/GameHUD';

function formatConnectionLabel(kind: ConnectionKind): string {
  if (kind === 'lan') return 'Conectado (Rede Local / LAN)';
  if (kind === 'p2p') return 'Conectado (P2P Direto)';
  if (kind === 'relay') return 'Conectado (Relay)';
  return 'Negociando ICE...';
}

function buildLobbyRenderKey(state: NetSessionStateSnapshot): string {
  return JSON.stringify({
    role: state.role,
    status: state.status,
    localSlot: state.localSlot,
    statusMessage: state.statusMessage,
    lobby: state.lobby,
  });
}

export function mountOnlineScreen(
  container: HTMLElement,
  navigate: (path: string) => void
): () => void {
  const cleanups: Array<() => void> = [];
  let engine: OnlineGameEngine | null = null;
  let hud: GameHUD | null = null;
  let lastLobbyRenderKey = '';

  const root = document.createElement('main');
  root.className = 'online-screen';

  const header = document.createElement('header');
  header.className = 'online-header';
  header.innerHTML = `
    <div class="online-header__brand">
      <span class="game-toolbar__eyebrow">WebRTC P2P • 1v1 &amp; 2v2 (Até 4 Jogadores)</span>
      <strong class="game-toolbar__title">Multiplayer Online</strong>
    </div>
    <div class="online-header__meta">
      <span class="online-pill" data-ref="conn-pill">Offline</span>
      <span class="online-pill" data-ref="ping-pill">Ping: -- ms</span>
      <button type="button" class="arcade-btn arcade-btn--ghost arcade-btn--compact" data-action="back-home">Menu</button>
    </div>
  `;

  const lobbyView = document.createElement('section');
  lobbyView.className = 'online-lobby';

  const stageView = document.createElement('section');
  stageView.className = 'online-match';
  stageView.hidden = true;

  root.append(header, lobbyView, stageView);
  container.replaceChildren(root);

  const connPill = header.querySelector<HTMLElement>('[data-ref="conn-pill"]')!;
  const pingPill = header.querySelector<HTMLElement>('[data-ref="ping-pill"]')!;
  const backHomeBtn = header.querySelector<HTMLButtonElement>('[data-action="back-home"]')!;

  const teardownMatch = (): void => {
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
        const key = buildLobbyRenderKey(state);
        if (key !== lastLobbyRenderKey) {
          lastLobbyRenderKey = key;
          renderLobbyState(state);
        }
      }
    },
    onWorldSnapshot: (snap) => {
      engine?.applyRemoteSnapshot(snap);
    },
    onMatchStart: (lobby) => {
      const st = session.getState();
      if (st.role === 'none') return;
      mountMatchStage(st.role, st.localSlot ?? 1, lobby);
    },
    onRematch: () => {
      engine?.resetMatch(session.getState().lobby);
    },
    onReturnLobby: () => {
      teardownMatch();
      const st = session.getState();
      lastLobbyRenderKey = buildLobbyRenderKey(st);
      renderLobbyState(st);
    },
    onPeerLeftDuringMatch: (slot) => {
      engine?.promoteSlotToCpu(slot);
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
  };

  const mountMatchStage = (
    role: 'host' | 'guest',
    localSlot: OnlinePlayerSlot,
    lobby: NetSessionStateSnapshot['lobby']
  ): void => {
    teardownMatch();
    lobbyView.hidden = true;
    stageView.hidden = false;

    const mySlotInfo = lobby.slots.find((s) => s.slot === localSlot);
    const teamLabel = mySlotInfo?.team === 'red' ? 'Time Vermelho' : 'Time Azul';
    const roleLabel =
      role === 'host'
        ? `P1 Host • ${teamLabel}`
        : `P${localSlot} • ${teamLabel}`;

    const bar = document.createElement('div');
    bar.className = 'online-match__bar';
    bar.innerHTML = `
      <span>Sala <strong>${lobby.roomCode}</strong> (${lobby.mode.toUpperCase()}) • Você é <strong>${roleLabel}</strong> • Controles: <kbd>WASD</kbd>/<kbd>Setas</kbd> Mover • <kbd>F</kbd>/<kbd>J</kbd> Rápido • <kbd>G</kbd>/<kbd>K</kbd> Forte • <kbd>H</kbd>/<kbd>L</kbd> Especial • <kbd>Shift</kbd>/<kbd>Enter</kbd> Esquiva</span>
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

  const renderSlotCard = (
    slot: NetLobbySlot,
    state: NetSessionStateSnapshot,
    fighterOpts: (selected: string) => string
  ): string => {
    const isHost = state.role === 'host';
    const isMine = state.localSlot === slot.slot;
    const is2v2 = state.lobby.mode === '2v2';
    const canPickChar = isMine || (isHost && !slot.connected);
    const canPickTeam = is2v2 && (isMine || isHost);

    const statusBadge = slot.connected
      ? slot.slot === 1
        ? 'Host'
        : 'Online'
      : slot.controlType === 'cpu'
        ? `CPU (${slot.cpuDifficulty})`
        : 'Aguardando...';

    const slotModeValue = slot.controlType === 'cpu' ? `cpu_${slot.cpuDifficulty}` : 'human';

    return `
      <div class="online-panel online-slot-card online-slot-card--${slot.team}" data-slot="${slot.slot}">
        <div class="online-slot-card__head">
          <h3>P${slot.slot} (${statusBadge}) ${isMine ? '— Você' : ''}</h3>
          <span class="online-team-pill online-team-pill--${slot.team}">
            ${slot.team === 'blue' ? 'Time Azul' : 'Time Vermelho'}
          </span>
        </div>

        <select class="online-select" data-ref="slot-fighter" data-slot="${slot.slot}" ${canPickChar ? '' : 'disabled'}>
          ${fighterOpts(slot.characterId)}
        </select>

        ${
          is2v2
            ? `
          <div class="online-slot-card__controls">
            <select class="online-select" data-ref="slot-team" data-slot="${slot.slot}" ${canPickTeam ? '' : 'disabled'}>
              <option value="blue" ${slot.team === 'blue' ? 'selected' : ''}>Time Azul</option>
              <option value="red" ${slot.team === 'red' ? 'selected' : ''}>Time Vermelho</option>
            </select>
            ${
              isHost && !slot.connected && slot.slot > 1
                ? `
              <select class="online-select" data-ref="slot-ctrl" data-slot="${slot.slot}">
                <option value="human" ${slotModeValue === 'human' ? 'selected' : ''}>Aguardando Amigo</option>
                <option value="cpu_easy" ${slotModeValue === 'cpu_easy' ? 'selected' : ''}>CPU Fácil</option>
                <option value="cpu_medium" ${slotModeValue === 'cpu_medium' ? 'selected' : ''}>CPU Médio</option>
                <option value="cpu_hard" ${slotModeValue === 'cpu_hard' ? 'selected' : ''}>CPU Difícil</option>
              </select>`
                : ''
            }
          </div>`
            : ''
        }

        <div class="online-ready-row">
          ${
            slot.connected
              ? `<span class="online-ready-tag" data-ready="${slot.ready}">${slot.ready ? 'PRONTO' : 'Escolhendo...'}</span>`
              : `<span class="online-ready-tag" data-ready="${slot.controlType === 'cpu'}">${slot.controlType === 'cpu' ? 'CPU PRONTA' : 'VAGA ABERTA'}</span>`
          }
          ${
            isMine
              ? `<button type="button" class="arcade-btn arcade-btn--compact" data-act="toggle-my-ready">${slot.ready ? 'Cancelar Pronto' : 'Marcar Pronto'}</button>`
              : ''
          }
        </div>
      </div>
    `;
  };

  const renderLobbyState = (state: NetSessionStateSnapshot): void => {
    const fighterOpts = (selected: string) =>
      ROSTER_LIST.map(
        (f) => `<option value="${f.characterId}" ${f.characterId === selected ? 'selected' : ''}>${f.displayName} (${f.special.name})</option>`
      ).join('');

    const arenaOpts = ARENAS.map(
      (a) => `<option value="${a.id}" ${a.id === state.lobby.arenaId ? 'selected' : ''}>${a.name}</option>`
    ).join('');

    const shareUrl = state.roomCode
      ? `${window.location.origin}/online?room=${encodeURIComponent(state.roomCode)}`
      : '';

    if (state.status === 'idle' || state.status === 'error' || state.status === 'disconnected') {
      lobbyView.innerHTML = `
        <div class="online-card online-card--entry">
          <h2>Arena P2P — 1v1 ou 2v2 (Até 4 Jogadores)</h2>
          <p class="online-status" data-kind="${state.status}">${state.statusMessage}</p>

          <div class="online-entry-grid">
            <div class="online-panel">
              <h3>Criar Sala (Host — P1)</h3>
              <p>Gera um código <code>SVC-XXXX</code> e link direto para até 3 amigos entrarem pelo navegador.</p>
              <div class="online-create-actions">
                <button type="button" class="arcade-btn" data-act="create-room-1v1">Criar Sala 1v1 (2P)</button>
                <button type="button" class="arcade-btn arcade-btn--ghost" data-act="create-room-2v2">Criar Sala 2v2 (4P)</button>
              </div>
            </div>

            <div class="online-panel">
              <h3>Entrar em Sala (P2 / P3 / P4)</h3>
              <p>Digite o código da sala ou abra o link enviado pelo Host.</p>
              <div class="online-join-row">
                <input type="text" class="online-input" data-ref="room-input" placeholder="SVC-4821" value="${urlRoomParam ?? state.roomCode ?? ''}" maxlength="8" />
                <button type="button" class="arcade-btn" data-act="join-room">Conectar</button>
              </div>
            </div>
          </div>

          <p class="online-hint">
            Canal WebRTC de baixa latência (sem bloqueio TCP) com interpolação suave a 60 FPS. Em 2v2, vagas não preenchidas podem ser completadas por CPU.
          </p>
        </div>
      `;

      lobbyView.querySelector<HTMLButtonElement>('[data-act="create-room-1v1"]')?.addEventListener('click', () => {
        session.createRoom(undefined, '1v1');
      });
      lobbyView.querySelector<HTMLButtonElement>('[data-act="create-room-2v2"]')?.addEventListener('click', () => {
        session.createRoom(undefined, '2v2');
      });

      const roomInput = lobbyView.querySelector<HTMLInputElement>('[data-ref="room-input"]');
      lobbyView.querySelector<HTMLButtonElement>('[data-act="join-room"]')?.addEventListener('click', () => {
        session.joinRoom(roomInput?.value ?? '');
      });
      return;
    }

    if (state.status === 'joining') {
      lobbyView.innerHTML = `
        <div class="online-card online-card--waiting">
          <h2>Conectando à ${state.roomCode}</h2>
          <p class="online-status">${state.statusMessage}</p>
          <button type="button" class="arcade-btn arcade-btn--ghost" data-act="cancel">Cancelar</button>
        </div>
      `;
      lobbyView.querySelector<HTMLButtonElement>('[data-act="cancel"]')?.addEventListener('click', () => {
        session.leaveRoom();
      });
      return;
    }

    // Hosting or Connected Lobby (Host can configure 1v1/2v2 & share link even while waiting for P2..P4)
    const isHost = state.role === 'host';
    const openSlotsCount = state.lobby.slots.filter((s) => !s.connected).length;
    const connectedHumansCount = state.lobby.slots.filter((s) => s.connected).length;
    const canStart = session.canStartMatch();
    const balancedTeams =
      state.lobby.slots.some((s) => s.team === 'blue') &&
      state.lobby.slots.some((s) => s.team === 'red');

    lobbyView.innerHTML = `
      <div class="online-card online-card--lobby">
        <div class="online-lobby__top">
          <div>
            <h2>Lobby • Sala ${state.roomCode} (${state.lobby.mode.toUpperCase()})</h2>
            <p class="online-status">${state.statusMessage}</p>
          </div>
          <div class="online-lobby__top-actions">
            ${
              isHost
                ? `
              <div class="online-mode-switch" role="group" aria-label="Modo da sala">
                <button type="button" class="arcade-btn arcade-btn--compact ${state.lobby.mode === '1v1' ? '' : 'arcade-btn--ghost'}" data-act="mode-1v1">1v1 (2P)</button>
                <button type="button" class="arcade-btn arcade-btn--compact ${state.lobby.mode === '2v2' ? '' : 'arcade-btn--ghost'}" data-act="mode-2v2">2v2 (4P)</button>
              </div>`
                : ''
            }
            <button type="button" class="arcade-btn arcade-btn--ghost arcade-btn--compact" data-act="leave">Sair da Sala</button>
          </div>
        </div>

        ${
          isHost && openSlotsCount > 0 && state.roomCode
            ? `
          <div class="online-share-strip">
            <div class="online-share-strip__code">
              <span class="online-code-badge online-code-badge--compact">${state.roomCode}</span>
              <span class="online-hint">Jogadores: ${connectedHumansCount}/${state.lobby.slots.length} • Envie o código ou link para convidar amigos</span>
            </div>
            <div class="online-share-actions">
              <button type="button" class="arcade-btn arcade-btn--compact" data-act="copy-code">Copiar Código</button>
              <button type="button" class="arcade-btn arcade-btn--ghost arcade-btn--compact" data-act="copy-link">Copiar Link</button>
            </div>
          </div>`
            : ''
        }

        <div class="online-lobby__grid ${state.lobby.mode === '2v2' ? 'online-lobby__grid--4p' : ''}">
          ${state.lobby.slots.map((slot) => renderSlotCard(slot, state, fighterOpts)).join('')}
        </div>

        <div class="online-panel online-panel--arena">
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
          ${
            state.lobby.mode === '2v2'
              ? `
            <label class="online-field">
              <span>Fogo Amigo</span>
              <button type="button" class="arcade-btn arcade-btn--ghost arcade-btn--compact" data-act="toggle-ff" ${isHost ? '' : 'disabled'}>
                ${state.lobby.friendlyFire ? 'ON' : 'OFF'}
              </button>
            </label>`
              : ''
          }
          ${
            isHost
              ? `<button type="button" class="arcade-btn" data-act="start-match" ${canStart && balancedTeams ? '' : 'disabled'}>Iniciar Partida</button>`
              : `<span class="online-wait-host">${canStart && balancedTeams ? 'Aguardando Host iniciar...' : 'Todos os jogadores conectados precisam marcar Pronto'}</span>`
          }
        </div>
      </div>
    `;

    lobbyView.querySelector<HTMLButtonElement>('[data-act="leave"]')?.addEventListener('click', () => {
      session.leaveRoom();
    });
    lobbyView.querySelector<HTMLButtonElement>('[data-act="copy-code"]')?.addEventListener('click', (e) => {
      void navigator.clipboard?.writeText(state.roomCode);
      (e.currentTarget as HTMLButtonElement).textContent = 'Código Copiado!';
    });
    lobbyView.querySelector<HTMLButtonElement>('[data-act="copy-link"]')?.addEventListener('click', (e) => {
      void navigator.clipboard?.writeText(shareUrl);
      (e.currentTarget as HTMLButtonElement).textContent = 'Link Copiado!';
    });
    lobbyView.querySelector<HTMLButtonElement>('[data-act="mode-1v1"]')?.addEventListener('click', () => {
      session.setHostLobbyConfig({ mode: '1v1' as OnlineMatchMode });
    });
    lobbyView.querySelector<HTMLButtonElement>('[data-act="mode-2v2"]')?.addEventListener('click', () => {
      session.setHostLobbyConfig({ mode: '2v2' as OnlineMatchMode });
    });
    lobbyView.querySelector<HTMLButtonElement>('[data-act="toggle-ff"]')?.addEventListener('click', () => {
      session.setHostLobbyConfig({ friendlyFire: !state.lobby.friendlyFire });
    });

    lobbyView.querySelectorAll<HTMLSelectElement>('[data-ref="slot-fighter"]').forEach((sel) => {
      sel.addEventListener('change', () => {
        const slotNum = Number(sel.dataset.slot) as OnlinePlayerSlot;
        if (isHost) {
          session.setSlotConfig(slotNum, { characterId: sel.value });
        } else if (state.localSlot === slotNum) {
          session.setGuestChoice({ characterId: sel.value });
        }
      });
    });

    lobbyView.querySelectorAll<HTMLSelectElement>('[data-ref="slot-team"]').forEach((sel) => {
      sel.addEventListener('change', () => {
        const slotNum = Number(sel.dataset.slot) as OnlinePlayerSlot;
        const team = sel.value as TeamId;
        if (isHost) {
          session.setSlotConfig(slotNum, { team });
        } else if (state.localSlot === slotNum) {
          session.setGuestChoice({ team });
        }
      });
    });

    lobbyView.querySelectorAll<HTMLSelectElement>('[data-ref="slot-ctrl"]').forEach((sel) => {
      sel.addEventListener('change', () => {
        const slotNum = Number(sel.dataset.slot) as OnlinePlayerSlot;
        const val = sel.value;
        if (val === 'human') {
          session.setSlotConfig(slotNum, { controlType: 'human' });
        } else {
          const diff = val.replace('cpu_', '') as Exclude<CpuDifficulty, 'off'>;
          session.setSlotConfig(slotNum, { controlType: 'cpu', cpuDifficulty: diff });
        }
      });
    });

    lobbyView.querySelector<HTMLButtonElement>('[data-act="toggle-my-ready"]')?.addEventListener('click', () => {
      const mine = state.lobby.slots.find((s) => s.slot === state.localSlot);
      if (!mine) return;
      if (isHost) {
        session.setHostLobbyConfig({ hostReady: !mine.ready });
      } else {
        session.setGuestChoice({ ready: !mine.ready });
      }
    });

    lobbyView.querySelector<HTMLSelectElement>('[data-ref="arena-select"]')?.addEventListener('change', (e) => {
      session.setHostLobbyConfig({ arenaId: (e.currentTarget as HTMLSelectElement).value as ArenaId });
    });
    lobbyView.querySelector<HTMLSelectElement>('[data-ref="stocks-select"]')?.addEventListener('change', (e) => {
      session.setHostLobbyConfig({ stocks: Number((e.currentTarget as HTMLSelectElement).value) });
    });
    lobbyView.querySelector<HTMLButtonElement>('[data-act="start-match"]')?.addEventListener('click', () => {
      session.startMatch();
    });
  };

  const handleBackHome = (): void => navigate('/');
  backHomeBtn.addEventListener('click', handleBackHome);
  cleanups.push(() => backHomeBtn.removeEventListener('click', handleBackHome));

  const initialState = session.getState();
  lastLobbyRenderKey = buildLobbyRenderKey(initialState);
  renderLobbyState(initialState);

  return () => {
    for (const fn of cleanups) fn();
    teardownMatch();
    session.destroy();
  };
}
