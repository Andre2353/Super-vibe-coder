import { ARENAS } from '../data/arenas';
import { ROSTER_LIST } from '../data/roster';
import type { ArenaDefinition, CpuDifficulty, MatchHudSnapshot } from '../engine/types';

export interface GameControlsHandlers {
  onSelectArena: (arenaId: ArenaDefinition['id']) => void;
  onChangeFighter: (slot: 1 | 2, characterId: string) => void;
  onChangeCpuDifficulty: (difficulty: CpuDifficulty) => void;
  onChangeStocks: (stocks: number) => void;
  onTogglePause: () => void;
  onRestart: () => void;
  onToggleDebug: () => void;
  onToggleMute: () => boolean;
  onVolumeChange: (volume: number) => void;
  onExitHome: () => void;
}

export interface GameControlsInitState {
  arenaId: ArenaDefinition['id'];
  p1Id: string;
  p2Id: string;
  cpuDifficulty: CpuDifficulty;
  stocks: number;
  volume: number;
  muted: boolean;
}

/**
 * Toolbar + collapsible keyboard guide for `/game-test`.
 * All interactive elements are wired to live engine actions and cleaned up on destroy().
 */
export class GameControls {
  public readonly toolbarElement: HTMLElement;
  public readonly helpBarElement: HTMLElement;

  private readonly arenaSelect: HTMLSelectElement;
  private readonly p1Select: HTMLSelectElement;
  private readonly p2Select: HTMLSelectElement;
  private readonly cpuSelect: HTMLSelectElement;
  private readonly stocksSelect: HTMLSelectElement;
  private readonly pauseBtn: HTMLButtonElement;
  private readonly restartBtn: HTMLButtonElement;
  private readonly debugBtn: HTMLButtonElement;
  private readonly muteBtn: HTMLButtonElement;
  private readonly volumeInput: HTMLInputElement;
  private readonly keysToggleBtn: HTMLButtonElement;
  private readonly exitBtn: HTMLButtonElement;

  private readonly cleanups: Array<() => void> = [];

  constructor(init: GameControlsInitState, handlers: GameControlsHandlers) {
    this.toolbarElement = document.createElement('header');
    this.toolbarElement.className = 'game-toolbar';

    const brand = document.createElement('div');
    brand.className = 'game-toolbar__brand';
    brand.innerHTML = `
      <span class="game-toolbar__eyebrow">4 Mapas • 16 Lutadores • CPU</span>
      <strong class="game-toolbar__title">Fantasy Smash Arena</strong>
    `;

    const configGroup = document.createElement('div');
    configGroup.className = 'game-toolbar__group';

    this.arenaSelect = this.createSelect(
      'Arena',
      ARENAS.map((a) => ({ value: a.id, label: a.name })),
      init.arenaId,
      configGroup
    );

    const fighterOptions = ROSTER_LIST.map((fighter) => ({
      value: fighter.characterId,
      label: fighter.displayName,
    }));

    this.p1Select = this.createSelect('P1', fighterOptions, init.p1Id, configGroup);
    this.p2Select = this.createSelect('P2', fighterOptions, init.p2Id, configGroup);

    this.cpuSelect = this.createSelect(
      'Modo P2',
      [
        { value: 'off', label: 'Humano' },
        { value: 'easy', label: 'CPU Fácil' },
        { value: 'medium', label: 'CPU Médio' },
        { value: 'hard', label: 'CPU Difícil' },
      ],
      init.cpuDifficulty,
      configGroup
    );

    this.stocksSelect = this.createSelect(
      'Stocks',
      [1, 2, 3, 4, 5].map((n) => ({ value: String(n), label: `${n} Stock${n > 1 ? 's' : ''}` })),
      String(init.stocks),
      configGroup
    );

    const actionsGroup = document.createElement('div');
    actionsGroup.className = 'game-toolbar__actions';

    this.pauseBtn = this.createButton('Pausar', 'arcade-btn arcade-btn--compact');
    this.restartBtn = this.createButton('Reiniciar', 'arcade-btn arcade-btn--compact');
    this.debugBtn = this.createButton('F3 Debug', 'arcade-btn arcade-btn--ghost arcade-btn--compact');
    this.keysToggleBtn = this.createButton('Teclas', 'arcade-btn arcade-btn--ghost arcade-btn--compact');

    const audioBox = document.createElement('div');
    audioBox.className = 'game-toolbar__audio';

    this.muteBtn = this.createButton(
      init.muted ? 'Som: Mudo' : 'Som: Ativo',
      'arcade-btn arcade-btn--ghost arcade-btn--compact'
    );

    this.volumeInput = document.createElement('input');
    this.volumeInput.type = 'range';
    this.volumeInput.className = 'game-toolbar__slider';
    this.volumeInput.min = '0';
    this.volumeInput.max = '100';
    this.volumeInput.value = String(Math.round(init.volume * 100));
    this.volumeInput.setAttribute('aria-label', 'Volume Geral');

    audioBox.append(this.muteBtn, this.volumeInput);

    this.exitBtn = this.createButton('Menu', 'arcade-btn arcade-btn--ghost arcade-btn--compact');

    actionsGroup.append(
      this.pauseBtn,
      this.restartBtn,
      this.debugBtn,
      this.keysToggleBtn,
      audioBox,
      this.exitBtn
    );

    this.toolbarElement.append(brand, configGroup, actionsGroup);

    // Compact controls cheat-sheet bar
    this.helpBarElement = document.createElement('section');
    this.helpBarElement.className = 'game-controls-guide';
    this.helpBarElement.innerHTML = `
      <div class="controls-guide__block">
        <strong class="controls-guide__p1">P1</strong>
        <span>Mover: <kbd>A</kbd><kbd>D</kbd> • Pulo: <kbd>W</kbd> • Rápido: <kbd>F</kbd> • Forte: <kbd>G</kbd> • Especial (Mira <kbd>W</kbd>/<kbd>S</kbd>): <kbd>H</kbd> • Esquiva: <kbd>Shift</kbd></span>
      </div>
      <div class="controls-guide__block">
        <strong class="controls-guide__p2">P2</strong>
        <span>Mover: <kbd>←</kbd><kbd>→</kbd> • Pulo: <kbd>↑</kbd> • Rápido: <kbd>J</kbd> • Forte: <kbd>K</kbd> • Especial (Mira <kbd>↑</kbd>/<kbd>↓</kbd>): <kbd>L</kbd> • Esquiva: <kbd>Enter</kbd>/<kbd>;</kbd></span>
      </div>
      <div class="controls-guide__block controls-guide__block--meta">
        <span>Hitboxes/Projéteis: <kbd>F3</kbd></span>
      </div>
    `;

    // Wire listeners cleanly
    this.bind(this.arenaSelect, 'change', () => {
      handlers.onSelectArena(this.arenaSelect.value as ArenaDefinition['id']);
      this.arenaSelect.blur();
    });
    this.bind(this.p1Select, 'change', () => {
      handlers.onChangeFighter(1, this.p1Select.value);
      this.p1Select.blur();
    });
    this.bind(this.p2Select, 'change', () => {
      handlers.onChangeFighter(2, this.p2Select.value);
      this.p2Select.blur();
    });
    this.bind(this.cpuSelect, 'change', () => {
      handlers.onChangeCpuDifficulty(this.cpuSelect.value as CpuDifficulty);
      this.cpuSelect.blur();
    });
    this.bind(this.stocksSelect, 'change', () => {
      handlers.onChangeStocks(Number(this.stocksSelect.value));
      this.stocksSelect.blur();
    });
    this.bind(this.pauseBtn, 'click', () => {
      handlers.onTogglePause();
      this.pauseBtn.blur();
    });
    this.bind(this.restartBtn, 'click', () => {
      handlers.onRestart();
      this.restartBtn.blur();
    });
    this.bind(this.debugBtn, 'click', () => {
      handlers.onToggleDebug();
      this.debugBtn.blur();
    });
    this.bind(this.keysToggleBtn, 'click', () => {
      this.helpBarElement.hidden = !this.helpBarElement.hidden;
      this.keysToggleBtn.classList.toggle('arcade-btn--active', !this.helpBarElement.hidden);
      this.keysToggleBtn.blur();
    });
    this.keysToggleBtn.classList.add('arcade-btn--active');

    this.bind(this.muteBtn, 'click', () => {
      const isMuted = handlers.onToggleMute();
      this.muteBtn.textContent = isMuted ? 'Som: Mudo' : 'Som: Ativo';
      this.muteBtn.classList.toggle('arcade-btn--active', !isMuted);
      this.muteBtn.blur();
    });

    this.bind(this.volumeInput, 'input', () => {
      handlers.onVolumeChange(Number(this.volumeInput.value) / 100);
    });

    this.bind(this.exitBtn, 'click', () => {
      handlers.onExitHome();
    });
  }

  public syncFromSnapshot(snapshot: MatchHudSnapshot): void {
    this.pauseBtn.textContent = snapshot.phase === 'paused' ? 'Retomar' : 'Pausar';
    this.pauseBtn.disabled = snapshot.phase === 'finished';
    this.debugBtn.classList.toggle('arcade-btn--active', snapshot.debugEnabled);
    if (this.arenaSelect.value !== snapshot.arenaId) {
      this.arenaSelect.value = snapshot.arenaId;
    }
  }

  public destroy(): void {
    for (const fn of this.cleanups) {
      fn();
    }
    this.cleanups.length = 0;
  }

  private createSelect(
    label: string,
    options: ReadonlyArray<{ value: string; label: string }>,
    initialValue: string,
    parent: HTMLElement
  ): HTMLSelectElement {
    const wrapper = document.createElement('label');
    wrapper.className = 'game-toolbar__field';

    const span = document.createElement('span');
    span.className = 'game-toolbar__field-label';
    span.textContent = label;

    const select = document.createElement('select');
    select.className = 'game-toolbar__select';
    for (const opt of options) {
      const o = document.createElement('option');
      o.value = opt.value;
      o.textContent = opt.label;
      if (opt.value === initialValue) {
        o.selected = true;
      }
      select.appendChild(o);
    }

    wrapper.append(span, select);
    parent.appendChild(wrapper);
    return select;
  }

  private createButton(text: string, className: string): HTMLButtonElement {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = className;
    btn.textContent = text;
    return btn;
  }

  private bind<K extends keyof HTMLElementEventMap>(
    el: HTMLElement,
    type: K,
    listener: (ev: HTMLElementEventMap[K]) => void
  ): void {
    const wrapped = listener as EventListener;
    el.addEventListener(type, wrapped);
    this.cleanups.push(() => el.removeEventListener(type, wrapped));
  }
}
