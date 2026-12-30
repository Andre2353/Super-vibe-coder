import { BASTILHA_FLUTUANTE } from '../data/arenas';
import { DEFAULT_P1_ID, DEFAULT_P2_ID } from '../data/roster';
import { GameEngine } from '../engine/core/GameEngine';
import { buildPresetFighterConfigs } from '../engine/core/TeamConfig';
import { DEFAULT_STOCKS } from '../engine/core/World';
import { serializeReplay } from '../engine/replay/ReplaySystem';
import type { ArenaSelectionId, FighterSlotConfig, MatchPreset } from '../engine/types';
import { GameControls } from '../ui/GameControls';
import { GameHUD } from '../ui/GameHUD';

export function mountGameTest(
  container: HTMLElement,
  navigate: (path: string) => void
): () => void {
  let currentArenaId: ArenaSelectionId = BASTILHA_FLUTUANTE.id;
  let currentPreset: MatchPreset = '1v1';
  let fighters: FighterSlotConfig[] = buildPresetFighterConfigs('1v1', DEFAULT_P1_ID, DEFAULT_P2_ID, 'off');
  let friendlyFire = false;
  let dynamicArenas = false;
  let stocks = DEFAULT_STOCKS;

  const root = document.createElement('main');
  root.className = 'game-test-screen';

  const stageViewport = document.createElement('section');
  stageViewport.className = 'game-stage';

  const canvasFrame = document.createElement('div');
  canvasFrame.className = 'game-stage__frame';

  const canvas = document.createElement('canvas');
  canvas.className = 'game-stage__canvas pixel-art';
  canvas.setAttribute('aria-label', 'Arena de Combate');

  let engine: GameEngine | null = null;

  const applyMatchConfig = (): void => {
    engine?.setMatchConfig({
      arenaId: currentArenaId,
      fighters: fighters.map((f) => ({ ...f })),
      friendlyFire,
      dynamicArenas,
      stocks,
    });
  };

  const hud = new GameHUD(() => {
    engine?.audio.unlock();
    applyMatchConfig();
  });

  const controls = new GameControls(
    {
      arenaId: currentArenaId,
      preset: currentPreset,
      fighters,
      friendlyFire,
      dynamicArenas,
      stocks,
      volume: 0.75,
      muted: false,
    },
    {
      onSelectArena: (arenaId) => {
        currentArenaId = arenaId;
        engine?.setArena(arenaId);
      },
      onSelectPreset: (preset) => {
        currentPreset = preset;
        const p1 = fighters.find((f) => f.team === 'blue')?.characterId ?? DEFAULT_P1_ID;
        const p2 = fighters.find((f) => f.team === 'red')?.characterId ?? DEFAULT_P2_ID;
        fighters = buildPresetFighterConfigs(preset, p1, p2, 'off');
        controls.setFighters(fighters, preset);
        applyMatchConfig();
      },
      onUpdateFighters: (nextFighters) => {
        fighters = nextFighters.map((f) => ({ ...f }));
        applyMatchConfig();
      },
      onToggleFriendlyFire: (enabled) => {
        friendlyFire = enabled;
        applyMatchConfig();
      },
      onToggleDynamicArenas: (enabled) => {
        dynamicArenas = enabled;
        applyMatchConfig();
      },
      onChangeStocks: (nextStocks) => {
        stocks = nextStocks;
        applyMatchConfig();
      },
      onTogglePause: () => {
        if (!engine) return;
        engine.audio.unlock();
        if (engine.world.phase === 'paused') {
          engine.resume();
        } else if (engine.world.phase === 'fighting') {
          engine.pause();
        }
      },
      onRestart: () => {
        engine?.audio.unlock();
        applyMatchConfig();
      },
      onToggleDebug: () => {
        if (!engine) return;
        engine.setDebugEnabled(!engine.isDebugEnabled());
      },
      onToggleMute: () => {
        if (!engine) return false;
        engine.audio.unlock();
        return engine.audio.toggleMute();
      },
      onVolumeChange: (volume) => {
        if (!engine) return;
        engine.audio.unlock();
        engine.audio.setMasterVolume(volume);
      },
      onExitHome: () => {
        navigate('/');
      },
      onToggleTraining: (enabled) => {
        engine?.setTrainingLabConfig({ enabled });
      },
      onToggleTrainingHitboxes: (showHitboxes) => {
        engine?.setTrainingLabConfig({ showHitboxes });
      },
      onChangeDummyMode: (dummyMode) => {
        engine?.setTrainingLabConfig({ dummyMode });
      },
      onChangeDummyDamage: (dummyResetDamage) => {
        engine?.setTrainingLabConfig({ dummyResetDamage });
        engine?.resetTrainingState();
      },
      onResetTraining: () => {
        engine?.resetTrainingState();
      },
      onToggleReplayRecord: () => {
        if (!engine) return false;
        if (engine.isRecordingReplay()) {
          const saved = engine.stopReplayRecording();
          if (saved) {
            controls.setReplayStatus(`Salvo (${saved.totalTicks}t)`);
          }
          return false;
        }
        engine.startReplayRecording();
        return true;
      },
      onPlayReplay: () => {
        if (!engine) return false;
        const last = engine.getLastReplay();
        if (!last) return false;
        return engine.playReplay(last);
      },
      onExportReplay: () => {
        if (!engine) return false;
        const last = engine.getLastReplay();
        if (!last) return false;
        const json = serializeReplay(last);
        const blob = new Blob([json], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `svc-replay-${last.resolvedArenaId}-${last.seed}.json`;
        link.click();
        URL.revokeObjectURL(url);
        return true;
      },
    }
  );

  canvasFrame.append(canvas, hud.element);
  stageViewport.appendChild(canvasFrame);
  root.append(
    controls.toolbarElement,
    controls.teamDrawerElement,
    controls.trainingDrawerElement,
    stageViewport,
    controls.helpBarElement
  );
  container.replaceChildren(root);

  engine = new GameEngine({
    canvas,
    arenaId: currentArenaId,
    fighters,
    friendlyFire,
    dynamicArenas,
    stocks,
    onHudUpdate: (snapshot) => {
      hud.update(snapshot);
      controls.syncFromSnapshot(snapshot);
    },
    onTrainingReadout: (readout) => {
      controls.updateTrainingReadout(readout);
    },
  });

  const handleUnlockAudio = (): void => {
    engine?.audio.unlock();
  };
  window.addEventListener('keydown', handleUnlockAudio, { once: true });
  root.addEventListener('pointerdown', handleUnlockAudio, { once: true });

  engine.start();

  return () => {
    window.removeEventListener('keydown', handleUnlockAudio);
    root.removeEventListener('pointerdown', handleUnlockAudio);
    controls.destroy();
    hud.destroy();
    engine?.destroy();
    engine = null;
  };
}
