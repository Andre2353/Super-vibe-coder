import { BASTILHA_FLUTUANTE } from '../data/arenas';
import { DEFAULT_P1_ID, DEFAULT_P2_ID } from '../data/roster';
import { GameEngine } from '../engine/core/GameEngine';
import { DEFAULT_STOCKS } from '../engine/core/World';
import type { ArenaDefinition, CpuDifficulty } from '../engine/types';
import { GameControls } from '../ui/GameControls';
import { GameHUD } from '../ui/GameHUD';

export function mountGameTest(
  container: HTMLElement,
  navigate: (path: string) => void
): () => void {
  let currentArenaId: ArenaDefinition['id'] = BASTILHA_FLUTUANTE.id;
  let p1Id = DEFAULT_P1_ID;
  let p2Id = DEFAULT_P2_ID;
  let cpuDifficulty: CpuDifficulty = 'off';
  let stocks = DEFAULT_STOCKS;

  const root = document.createElement('main');
  root.className = 'game-test-screen';

  const stageViewport = document.createElement('section');
  stageViewport.className = 'game-stage';

  const canvasFrame = document.createElement('div');
  canvasFrame.className = 'game-stage__frame';

  const canvas = document.createElement('canvas');
  canvas.className = 'game-stage__canvas pixel-art';
  canvas.setAttribute('aria-label', 'Arena de Combate 1v1');

  let engine: GameEngine | null = null;

  const hud = new GameHUD(() => {
    engine?.audio.unlock();
    engine?.reset({
      arenaId: currentArenaId,
      p1CharacterId: p1Id,
      p2CharacterId: p2Id,
      stocks,
    });
  });

  const controls = new GameControls(
    {
      arenaId: currentArenaId,
      p1Id,
      p2Id,
      cpuDifficulty,
      stocks,
      volume: 0.75,
      muted: false,
    },
    {
      onSelectArena: (arenaId) => {
        currentArenaId = arenaId;
        engine?.setArena(arenaId);
      },
      onChangeFighter: (slot, characterId) => {
        if (slot === 1) {
          p1Id = characterId;
        } else {
          p2Id = characterId;
        }
        engine?.setMatchConfig({
          arenaId: currentArenaId,
          p1CharacterId: p1Id,
          p2CharacterId: p2Id,
          stocks,
        });
      },
      onChangeCpuDifficulty: (difficulty) => {
        cpuDifficulty = difficulty;
        engine?.setCpuDifficulty(difficulty);
      },
      onChangeStocks: (nextStocks) => {
        stocks = nextStocks;
        engine?.setMatchConfig({
          arenaId: currentArenaId,
          p1CharacterId: p1Id,
          p2CharacterId: p2Id,
          stocks,
        });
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
        engine?.reset({
          arenaId: currentArenaId,
          p1CharacterId: p1Id,
          p2CharacterId: p2Id,
          stocks,
        });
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
    }
  );

  canvasFrame.append(canvas, hud.element);
  stageViewport.appendChild(canvasFrame);
  root.append(controls.toolbarElement, stageViewport, controls.helpBarElement);
  container.replaceChildren(root);

  engine = new GameEngine({
    canvas,
    arenaId: currentArenaId,
    p1CharacterId: p1Id,
    p2CharacterId: p2Id,
    cpuDifficulty,
    stocks,
    onHudUpdate: (snapshot) => {
      hud.update(snapshot);
      controls.syncFromSnapshot(snapshot);
    },
  });

  // Unlock Web Audio API on first user keydown or pointerdown inside the test screen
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
