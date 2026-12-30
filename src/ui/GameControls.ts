import { ARENAS } from '../data/arenas';
import { ROSTER_LIST } from '../data/roster';
import {
  TRAINING_DAMAGE_PRESETS,
  type TrainingDummyMode,
  type TrainingLabReadout,
} from '../engine/training/TrainingLabController';
import type {
  ArenaSelectionId,
  CpuDifficulty,
  FighterSlotConfig,
  MatchHudSnapshot,
  MatchPreset,
  TeamId,
} from '../engine/types';

export interface GameControlsHandlers {
  onSelectArena: (arenaId: ArenaSelectionId) => void;
  onSelectPreset: (preset: MatchPreset) => void;
  onUpdateFighters: (fighters: FighterSlotConfig[]) => void;
  onToggleFriendlyFire: (enabled: boolean) => void;
  onToggleDynamicArenas: (enabled: boolean) => void;
  onChangeStocks: (stocks: number) => void;
  onTogglePause: () => void;
  onRestart: () => void;
  onToggleDebug: () => void;
  onToggleMute: () => boolean;
  onVolumeChange: (volume: number) => void;
  onExitHome: () => void;
  onToggleTraining: (enabled: boolean) => void;
  onToggleTrainingHitboxes: (show: boolean) => void;
  onChangeDummyMode: (mode: TrainingDummyMode) => void;
  onChangeDummyDamage: (damage: number) => void;
  onResetTraining: () => void;
  onToggleReplayRecord: () => boolean;
  onPlayReplay: () => boolean;
  onExportReplay: () => boolean;
}

export interface GameControlsInitState {
  arenaId: ArenaSelectionId;
  preset: MatchPreset;
  fighters: FighterSlotConfig[];
  friendlyFire: boolean;
  dynamicArenas: boolean;
  stocks: number;
  volume: number;
  muted: boolean;
}

/**
 * Toolbar + collapsible Team/Slots drawer + keyboard reference guide for `/game-test`.
 * Supports 1v1, 2v2, 3v3, asymmetric teams (2..6 fighters), and Friendly Fire toggle.
 */
export class GameControls {
  public readonly toolbarElement: HTMLElement;
  public readonly teamDrawerElement: HTMLElement;
  public readonly trainingDrawerElement: HTMLElement;
  public readonly helpBarElement: HTMLElement;

  private readonly arenaSelect: HTMLSelectElement;
  private readonly stocksSelect: HTMLSelectElement;
  private readonly presetBtns: Record<MatchPreset, HTMLButtonElement>;
  private readonly ffBtn: HTMLButtonElement;
  private readonly dynamicBtn: HTMLButtonElement;
  private readonly teamsToggleBtn: HTMLButtonElement;
  private readonly labToggleBtn: HTMLButtonElement;
  private readonly trainingHitboxBtn: HTMLButtonElement;
  private readonly dummyModeSelect: HTMLSelectElement;
  private readonly dummyDamageSelect: HTMLSelectElement;
  private readonly trainingResetBtn: HTMLButtonElement;
  private readonly replayRecordBtn: HTMLButtonElement;
  private readonly replayPlayBtn: HTMLButtonElement;
  private readonly replayExportBtn: HTMLButtonElement;
  private readonly replayStatusSpan: HTMLSpanElement;
  private readonly readoutP1Span: HTMLSpanElement;
  private readonly readoutDummySpan: HTMLSpanElement;
  private readonly pauseBtn: HTMLButtonElement;
  private readonly restartBtn: HTMLButtonElement;
  private readonly debugBtn: HTMLButtonElement;
  private readonly muteBtn: HTMLButtonElement;
  private readonly volumeInput: HTMLInputElement;
  private readonly keysToggleBtn: HTMLButtonElement;
  private readonly exitBtn: HTMLButtonElement;

  private currentFighters: FighterSlotConfig[];
  private currentFriendlyFire: boolean;
  private currentDynamicArenas: boolean;
  private currentTrainingEnabled = false;
  private currentTrainingHitboxes = true;
  private readonly handlers: GameControlsHandlers;
  private readonly cleanups: Array<() => void> = [];

  constructor(init: GameControlsInitState, handlers: GameControlsHandlers) {
    this.handlers = handlers;
    this.currentFighters = init.fighters.map((f) => ({ ...f }));
    this.currentFriendlyFire = init.friendlyFire;
    this.currentDynamicArenas = init.dynamicArenas;

    this.toolbarElement = document.createElement('header');
    this.toolbarElement.className = 'game-toolbar';

    const brand = document.createElement('div');
    brand.className = 'game-toolbar__brand';
    brand.innerHTML = `
      <span class="game-toolbar__eyebrow">1v1 • 2v2 • 3v3 Team Battle</span>
      <strong class="game-toolbar__title">Fantasy Smash Arena</strong>
    `;

    const configGroup = document.createElement('div');
    configGroup.className = 'game-toolbar__group';

    const presetRow = document.createElement('div');
    presetRow.className = 'game-toolbar__presets';
    this.presetBtns = {
      '1v1': this.createButton('1v1', 'arcade-btn arcade-btn--ghost arcade-btn--compact'),
      '2v2': this.createButton('2v2', 'arcade-btn arcade-btn--ghost arcade-btn--compact'),
      '3v3': this.createButton('3v3', 'arcade-btn arcade-btn--ghost arcade-btn--compact'),
    };
    this.setActivePresetButton(init.preset);
    presetRow.append(this.presetBtns['1v1'], this.presetBtns['2v2'], this.presetBtns['3v3']);
    configGroup.appendChild(presetRow);

    this.arenaSelect = this.createSelect(
      'Arena',
      [
        { value: 'random', label: 'Aleatório (Random)' },
        ...ARENAS.map((a) => ({ value: a.id, label: a.name })),
      ],
      init.arenaId,
      configGroup
    );

    this.stocksSelect = this.createSelect(
      'Stocks',
      [1, 2, 3, 4, 5].map((n) => ({ value: String(n), label: `${n}` })),
      String(init.stocks),
      configGroup
    );

    this.ffBtn = this.createButton(
      init.friendlyFire ? 'Fogo Amigo: ON' : 'Fogo Amigo: OFF',
      'arcade-btn arcade-btn--ghost arcade-btn--compact'
    );
    this.ffBtn.classList.toggle('arcade-btn--active', init.friendlyFire);

    this.dynamicBtn = this.createButton(
      init.dynamicArenas ? 'Arenas Dinâmicas: ON' : 'Arenas Dinâmicas: OFF',
      'arcade-btn arcade-btn--ghost arcade-btn--compact'
    );
    this.dynamicBtn.classList.toggle('arcade-btn--active', init.dynamicArenas);

    this.teamsToggleBtn = this.createButton(
      `Times (${this.currentFighters.length})`,
      'arcade-btn arcade-btn--ghost arcade-btn--compact'
    );
    this.labToggleBtn = this.createButton(
      'Treino: OFF',
      'arcade-btn arcade-btn--ghost arcade-btn--compact'
    );
    configGroup.append(this.ffBtn, this.dynamicBtn, this.teamsToggleBtn, this.labToggleBtn);

    const actionsGroup = document.createElement('div');
    actionsGroup.className = 'game-toolbar__actions';

    this.pauseBtn = this.createButton('Pausar', 'arcade-btn arcade-btn--compact');
    this.restartBtn = this.createButton('Reiniciar', 'arcade-btn arcade-btn--compact');
    this.debugBtn = this.createButton('F3', 'arcade-btn arcade-btn--ghost arcade-btn--compact');
    this.keysToggleBtn = this.createButton('Teclas', 'arcade-btn arcade-btn--ghost arcade-btn--compact');

    const audioBox = document.createElement('div');
    audioBox.className = 'game-toolbar__audio';
    this.muteBtn = this.createButton(
      init.muted ? 'Mudo' : 'Som',
      'arcade-btn arcade-btn--ghost arcade-btn--compact'
    );
    this.volumeInput = document.createElement('input');
    this.volumeInput.type = 'range';
    this.volumeInput.className = 'game-toolbar__slider';
    this.volumeInput.min = '0';
    this.volumeInput.max = '100';
    this.volumeInput.value = String(Math.round(init.volume * 100));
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

    // Collapsible Team & Slot Config Drawer (2 to 6 fighters)
    this.teamDrawerElement = document.createElement('section');
    this.teamDrawerElement.className = 'team-config-drawer';
    this.teamDrawerElement.hidden = true;
    this.renderTeamDrawer();

    // Collapsible Training Lab + Compact Replay Drawer
    this.trainingDrawerElement = document.createElement('section');
    this.trainingDrawerElement.className = 'training-lab-drawer';
    this.trainingDrawerElement.hidden = true;

    const labRow = document.createElement('div');
    labRow.className = 'training-lab-drawer__row';

    this.trainingHitboxBtn = this.createButton(
      'Hitboxes: ON',
      'arcade-btn arcade-btn--ghost arcade-btn--compact arcade-btn--active'
    );
    this.dummyModeSelect = this.createSelect(
      'Dummy',
      [
        { value: 'stand', label: 'Parado' },
        { value: 'recover', label: 'Recuperar' },
        { value: 'ledge_tech', label: 'Ledge-Tech' },
        { value: 'evade', label: 'Esquivar' },
      ],
      'recover',
      labRow
    );
    this.dummyDamageSelect = this.createSelect(
      'Dummy %',
      TRAINING_DAMAGE_PRESETS.map((n) => ({ value: String(n), label: `${n}%` })),
      '0',
      labRow
    );
    this.trainingResetBtn = this.createButton(
      'Reset Pos/Stocks',
      'arcade-btn arcade-btn--compact'
    );

    const replayGroup = document.createElement('div');
    replayGroup.className = 'training-lab-drawer__replays';
    this.replayRecordBtn = this.createButton(
      'Gravar Replay',
      'arcade-btn arcade-btn--ghost arcade-btn--compact'
    );
    this.replayPlayBtn = this.createButton(
      'Rever',
      'arcade-btn arcade-btn--ghost arcade-btn--compact'
    );
    this.replayExportBtn = this.createButton(
      'Exportar JSON',
      'arcade-btn arcade-btn--ghost arcade-btn--compact'
    );
    this.replayStatusSpan = document.createElement('span');
    this.replayStatusSpan.className = 'training-lab-drawer__status';
    this.replayStatusSpan.textContent = 'Replay: pronto';
    replayGroup.append(
      this.replayRecordBtn,
      this.replayPlayBtn,
      this.replayExportBtn,
      this.replayStatusSpan
    );

    labRow.prepend(this.trainingHitboxBtn);
    labRow.append(this.trainingResetBtn, replayGroup);

    const readoutRow = document.createElement('div');
    readoutRow.className = 'training-lab-drawer__readout';
    this.readoutP1Span = document.createElement('span');
    this.readoutP1Span.textContent = 'P1: idle | 0% | DI(0,0)';
    this.readoutDummySpan = document.createElement('span');
    this.readoutDummySpan.textContent = 'Dummy: idle | 0% | DI(0,0)';
    readoutRow.append(this.readoutP1Span, this.readoutDummySpan);

    this.trainingDrawerElement.append(labRow, readoutRow);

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
    `;

    // Bind events
    (['1v1', '2v2', '3v3'] as const).forEach((preset) => {
      this.bind(this.presetBtns[preset], 'click', () => {
        this.setActivePresetButton(preset);
        handlers.onSelectPreset(preset);
        this.presetBtns[preset].blur();
      });
    });

    this.bind(this.arenaSelect, 'change', () => {
      handlers.onSelectArena(this.arenaSelect.value as ArenaSelectionId);
      this.arenaSelect.blur();
    });
    this.bind(this.stocksSelect, 'change', () => {
      handlers.onChangeStocks(Number(this.stocksSelect.value));
      this.stocksSelect.blur();
    });
    this.bind(this.ffBtn, 'click', () => {
      this.currentFriendlyFire = !this.currentFriendlyFire;
      this.ffBtn.textContent = this.currentFriendlyFire ? 'Fogo Amigo: ON' : 'Fogo Amigo: OFF';
      this.ffBtn.classList.toggle('arcade-btn--active', this.currentFriendlyFire);
      handlers.onToggleFriendlyFire(this.currentFriendlyFire);
      this.ffBtn.blur();
    });
    this.bind(this.dynamicBtn, 'click', () => {
      this.currentDynamicArenas = !this.currentDynamicArenas;
      this.dynamicBtn.textContent = this.currentDynamicArenas
        ? 'Arenas Dinâmicas: ON'
        : 'Arenas Dinâmicas: OFF';
      this.dynamicBtn.classList.toggle('arcade-btn--active', this.currentDynamicArenas);
      handlers.onToggleDynamicArenas(this.currentDynamicArenas);
      this.dynamicBtn.blur();
    });
    this.bind(this.teamsToggleBtn, 'click', () => {
      this.teamDrawerElement.hidden = !this.teamDrawerElement.hidden;
      this.teamsToggleBtn.classList.toggle('arcade-btn--active', !this.teamDrawerElement.hidden);
      this.teamsToggleBtn.blur();
    });
    this.bind(this.labToggleBtn, 'click', () => {
      this.currentTrainingEnabled = !this.currentTrainingEnabled;
      this.labToggleBtn.textContent = this.currentTrainingEnabled ? 'Treino: ON' : 'Treino: OFF';
      this.labToggleBtn.classList.toggle('arcade-btn--active', this.currentTrainingEnabled);
      this.trainingDrawerElement.hidden = !this.currentTrainingEnabled;
      handlers.onToggleTraining(this.currentTrainingEnabled);
      this.labToggleBtn.blur();
    });
    this.bind(this.trainingHitboxBtn, 'click', () => {
      this.currentTrainingHitboxes = !this.currentTrainingHitboxes;
      this.trainingHitboxBtn.textContent = this.currentTrainingHitboxes
        ? 'Hitboxes: ON'
        : 'Hitboxes: OFF';
      this.trainingHitboxBtn.classList.toggle('arcade-btn--active', this.currentTrainingHitboxes);
      handlers.onToggleTrainingHitboxes(this.currentTrainingHitboxes);
      this.trainingHitboxBtn.blur();
    });
    this.bind(this.dummyModeSelect, 'change', () => {
      handlers.onChangeDummyMode(this.dummyModeSelect.value as TrainingDummyMode);
      this.dummyModeSelect.blur();
    });
    this.bind(this.dummyDamageSelect, 'change', () => {
      handlers.onChangeDummyDamage(Number(this.dummyDamageSelect.value));
      this.dummyDamageSelect.blur();
    });
    this.bind(this.trainingResetBtn, 'click', () => {
      handlers.onResetTraining();
      this.trainingResetBtn.blur();
    });
    this.bind(this.replayRecordBtn, 'click', () => {
      const recording = handlers.onToggleReplayRecord();
      this.replayRecordBtn.textContent = recording ? 'Parar Rec' : 'Gravar Replay';
      this.replayRecordBtn.classList.toggle('arcade-btn--active', recording);
      this.replayStatusSpan.textContent = recording ? 'Gravando...' : 'Replay salvo';
      this.replayRecordBtn.blur();
    });
    this.bind(this.replayPlayBtn, 'click', () => {
      const started = handlers.onPlayReplay();
      this.replayStatusSpan.textContent = started ? 'Reproduzindo...' : 'Sem replay salvo';
      this.replayPlayBtn.blur();
    });
    this.bind(this.replayExportBtn, 'click', () => {
      const exported = handlers.onExportReplay();
      this.replayStatusSpan.textContent = exported ? 'JSON exportado' : 'Sem replay salvo';
      this.replayExportBtn.blur();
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
      this.muteBtn.textContent = isMuted ? 'Mudo' : 'Som';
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

  public setFighters(fighters: FighterSlotConfig[], preset?: MatchPreset): void {
    this.currentFighters = fighters.map((f) => ({ ...f }));
    this.teamsToggleBtn.textContent = `Times (${this.currentFighters.length})`;
    if (preset) {
      this.setActivePresetButton(preset);
    }
    this.renderTeamDrawer();
  }

  public syncFromSnapshot(snapshot: MatchHudSnapshot): void {
    this.pauseBtn.textContent = snapshot.phase === 'paused' ? 'Retomar' : 'Pausar';
    this.pauseBtn.disabled = snapshot.phase === 'finished';
    this.debugBtn.classList.toggle('arcade-btn--active', snapshot.debugEnabled);
    if (this.arenaSelect.value !== 'random' && this.arenaSelect.value !== snapshot.arenaId) {
      this.arenaSelect.value = snapshot.arenaId;
    }
  }

  public updateTrainingReadout(readout: TrainingLabReadout): void {
    if (readout.p1) {
      const f = readout.p1;
      const move = f.attackId
        ? `${f.attackId} ${f.moveTick}t [${f.startup}/${f.active}/${f.recovery}]`
        : '—';
      this.readoutP1Span.textContent = `P1 ${f.characterId}: ${f.action} | ${f.damage}% | stun:${f.hitstunTicks} lag:${f.landingLagTicks} | ${move} | DI(${f.diX},${f.diY})`;
    }
    if (readout.dummy) {
      const d = readout.dummy;
      this.readoutDummySpan.textContent = `Dummy ${d.characterId} (${readout.dummyMode}): ${d.action} | ${d.damage}% | stun:${d.hitstunTicks} lag:${d.landingLagTicks} | DI(${d.diX},${d.diY})`;
    }
  }

  public setReplayStatus(text: string): void {
    this.replayStatusSpan.textContent = text;
  }

  public destroy(): void {
    for (const fn of this.cleanups) fn();
    this.cleanups.length = 0;
  }

  private setActivePresetButton(active: MatchPreset): void {
    (['1v1', '2v2', '3v3'] as const).forEach((p) => {
      this.presetBtns[p].classList.toggle('arcade-btn--active', p === active);
    });
  }

  private renderTeamDrawer(): void {
    this.teamDrawerElement.replaceChildren();
    const grid = document.createElement('div');
    grid.className = 'team-config-drawer__grid';

    this.currentFighters.forEach((slot, idx) => {
      const row = document.createElement('div');
      row.className = `team-slot-row team-slot-row--${slot.team}`;

      const label = document.createElement('strong');
      label.textContent = `#${idx + 1}`;

      const charSel = document.createElement('select');
      charSel.className = 'game-toolbar__select';
      for (const f of ROSTER_LIST) {
        const opt = document.createElement('option');
        opt.value = f.characterId;
        opt.textContent = f.displayName;
        if (f.characterId === slot.characterId) opt.selected = true;
        charSel.appendChild(opt);
      }
      charSel.addEventListener('change', () => {
        this.currentFighters[idx]!.characterId = charSel.value;
        this.handlers.onUpdateFighters(this.currentFighters.map((f) => ({ ...f })));
        charSel.blur();
      });

      const teamSel = document.createElement('select');
      teamSel.className = 'game-toolbar__select';
      for (const t of [
        { v: 'blue', l: 'Time Azul' },
        { v: 'red', l: 'Time Vermelho' },
      ] as const) {
        const opt = document.createElement('option');
        opt.value = t.v;
        opt.textContent = t.l;
        if (t.v === slot.team) opt.selected = true;
        teamSel.appendChild(opt);
      }
      teamSel.addEventListener('change', () => {
        const nextTeam = teamSel.value as TeamId;
        const remainingOnOldTeam = this.currentFighters.filter(
          (f, i) => i !== idx && f.team === slot.team
        ).length;
        if (remainingOnOldTeam === 0) {
          teamSel.value = slot.team;
          return;
        }
        this.currentFighters[idx]!.team = nextTeam;
        this.renderTeamDrawer();
        this.handlers.onUpdateFighters(this.currentFighters.map((f) => ({ ...f })));
      });

      const ctrlSel = document.createElement('select');
      ctrlSel.className = 'game-toolbar__select';
      const currentCtrlVal =
        slot.controlType === 'human'
          ? slot.humanSlot === 2
            ? 'human_p2'
            : 'human_p1'
          : `cpu_${slot.cpuDifficulty ?? 'medium'}`;
      for (const optDef of [
        { v: 'human_p1', l: 'Humano P1' },
        { v: 'human_p2', l: 'Humano P2' },
        { v: 'cpu_easy', l: 'CPU Fácil' },
        { v: 'cpu_medium', l: 'CPU Médio' },
        { v: 'cpu_hard', l: 'CPU Difícil' },
      ]) {
        const opt = document.createElement('option');
        opt.value = optDef.v;
        opt.textContent = optDef.l;
        if (optDef.v === currentCtrlVal) opt.selected = true;
        ctrlSel.appendChild(opt);
      }
      ctrlSel.addEventListener('change', () => {
        const val = ctrlSel.value;
        if (val === 'human_p1' || val === 'human_p2') {
          slot.controlType = 'human';
          slot.humanSlot = val === 'human_p1' ? 1 : 2;
          slot.cpuDifficulty = undefined;
        } else {
          slot.controlType = 'cpu';
          slot.humanSlot = undefined;
          slot.cpuDifficulty = val.replace('cpu_', '') as Exclude<CpuDifficulty, 'off'>;
        }
        this.handlers.onUpdateFighters(this.currentFighters.map((f) => ({ ...f })));
        ctrlSel.blur();
      });

      row.append(label, charSel, teamSel, ctrlSel);

      const sameTeamCount = this.currentFighters.filter((f) => f.team === slot.team).length;
      if (this.currentFighters.length > 2 && sameTeamCount > 1) {
        const rmBtn = this.createButton('×', 'arcade-btn arcade-btn--ghost arcade-btn--compact');
        rmBtn.addEventListener('click', () => {
          this.currentFighters.splice(idx, 1);
          this.teamsToggleBtn.textContent = `Times (${this.currentFighters.length})`;
          this.renderTeamDrawer();
          this.handlers.onUpdateFighters(this.currentFighters.map((f) => ({ ...f })));
        });
        row.appendChild(rmBtn);
      }

      grid.appendChild(row);
    });

    const footer = document.createElement('div');
    footer.className = 'team-config-drawer__footer';
    if (this.currentFighters.length < 6) {
      const addBtn = this.createButton(
        '+ Adicionar Lutador (Assimetria ex: 2v3)',
        'arcade-btn arcade-btn--ghost arcade-btn--compact'
      );
      addBtn.addEventListener('click', () => {
        const blueCount = this.currentFighters.filter((f) => f.team === 'blue').length;
        const redCount = this.currentFighters.length - blueCount;
        const nextTeam: TeamId = blueCount <= redCount ? 'blue' : 'red';
        this.currentFighters.push({
          slotId: this.currentFighters.length,
          characterId: ROSTER_LIST[this.currentFighters.length % ROSTER_LIST.length]!.characterId,
          team: nextTeam,
          controlType: 'cpu',
          cpuDifficulty: 'medium',
        });
        this.teamsToggleBtn.textContent = `Times (${this.currentFighters.length})`;
        this.renderTeamDrawer();
        this.handlers.onUpdateFighters(this.currentFighters.map((f) => ({ ...f })));
      });
      footer.appendChild(addBtn);
    }

    this.teamDrawerElement.append(grid, footer);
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
      if (opt.value === initialValue) o.selected = true;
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
