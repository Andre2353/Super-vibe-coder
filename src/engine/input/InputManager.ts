import type { PlayerInputFrame } from '../types';

export type LocalKeyboardSlot = 1 | 2;

export const INPUT_BIT_LEFT = 1 << 0;
export const INPUT_BIT_RIGHT = 1 << 1;
export const INPUT_BIT_UP = 1 << 2;
export const INPUT_BIT_DOWN = 1 << 3;
export const INPUT_BIT_QUICK = 1 << 4;
export const INPUT_BIT_HEAVY = 1 << 5;
export const INPUT_BIT_SPECIAL = 1 << 6;
export const INPUT_BIT_DODGE = 1 << 7;

export function createEmptyInputFrame(): PlayerInputFrame {
  return {
    left: false,
    right: false,
    up: false,
    down: false,
    jumpPressed: false,
    downPressed: false,
    quickAttackPressed: false,
    heavyAttackPressed: false,
    specialPressed: false,
    dodgePressed: false,
  };
}

export function encodeInputMask(frame: PlayerInputFrame): number {
  let mask = 0;
  if (frame.left) mask |= INPUT_BIT_LEFT;
  if (frame.right) mask |= INPUT_BIT_RIGHT;
  if (frame.up || frame.jumpPressed) mask |= INPUT_BIT_UP;
  if (frame.down || frame.downPressed) mask |= INPUT_BIT_DOWN;
  if (frame.quickAttackPressed) mask |= INPUT_BIT_QUICK;
  if (frame.heavyAttackPressed) mask |= INPUT_BIT_HEAVY;
  if (frame.specialPressed) mask |= INPUT_BIT_SPECIAL;
  if (frame.dodgePressed) mask |= INPUT_BIT_DODGE;
  return mask;
}

export function decodeInputMask(mask: number, previousMask = 0): PlayerInputFrame {
  const newlyPressed = mask & ~previousMask;
  return {
    left: (mask & INPUT_BIT_LEFT) !== 0,
    right: (mask & INPUT_BIT_RIGHT) !== 0,
    up: (mask & INPUT_BIT_UP) !== 0,
    down: (mask & INPUT_BIT_DOWN) !== 0,
    jumpPressed: (newlyPressed & INPUT_BIT_UP) !== 0,
    downPressed: (newlyPressed & INPUT_BIT_DOWN) !== 0,
    quickAttackPressed: (newlyPressed & INPUT_BIT_QUICK) !== 0,
    heavyAttackPressed: (newlyPressed & INPUT_BIT_HEAVY) !== 0,
    specialPressed: (newlyPressed & INPUT_BIT_SPECIAL) !== 0,
    dodgePressed: (newlyPressed & INPUT_BIT_DODGE) !== 0,
  };
}

type BindableAction =
  | 'left'
  | 'right'
  | 'up'
  | 'down'
  | 'quick'
  | 'heavy'
  | 'special'
  | 'dodge';

interface KeyMapping {
  player: LocalKeyboardSlot;
  action: BindableAction;
}

const CODE_MAPPINGS: Readonly<Record<string, KeyMapping>> = {
  // Player 1
  KeyA: { player: 1, action: 'left' },
  KeyD: { player: 1, action: 'right' },
  KeyW: { player: 1, action: 'up' },
  KeyS: { player: 1, action: 'down' },
  KeyF: { player: 1, action: 'quick' },
  KeyG: { player: 1, action: 'heavy' },
  KeyH: { player: 1, action: 'special' },
  ShiftLeft: { player: 1, action: 'dodge' },
  ShiftRight: { player: 1, action: 'dodge' },

  // Player 2
  ArrowLeft: { player: 2, action: 'left' },
  ArrowRight: { player: 2, action: 'right' },
  ArrowUp: { player: 2, action: 'up' },
  ArrowDown: { player: 2, action: 'down' },
  KeyJ: { player: 2, action: 'quick' },
  KeyK: { player: 2, action: 'heavy' },
  KeyL: { player: 2, action: 'special' },
  Enter: { player: 2, action: 'dodge' },
  NumpadEnter: { player: 2, action: 'dodge' },
  Semicolon: { player: 2, action: 'dodge' },
};

interface InternalPlayerKeys {
  held: Record<BindableAction, boolean>;
  edgePressed: Record<BindableAction, boolean>;
}

function createInternalKeys(): InternalPlayerKeys {
  return {
    held: {
      left: false,
      right: false,
      up: false,
      down: false,
      quick: false,
      heavy: false,
      special: false,
      dodge: false,
    },
    edgePressed: {
      left: false,
      right: false,
      up: false,
      down: false,
      quick: false,
      heavy: false,
      special: false,
      dodge: false,
    },
  };
}

/**
 * Centralized keyboard input system for P1 & P2 + F3 debug toggle.
 * Normalizes KeyboardEvent.code (plus `;` fallback for ABNT2 keyboards),
 * ignores auto-repeat, clears state on window blur, and never leaks listeners.
 */
export class InputManager {
  private readonly players: Record<LocalKeyboardSlot, InternalPlayerKeys> = {
    1: createInternalKeys(),
    2: createInternalKeys(),
  };

  private attachedTarget: Window | null = null;
  private onDebugToggle: (() => void) | null = null;

  public setDebugToggleHandler(handler: (() => void) | null): void {
    this.onDebugToggle = handler;
  }

  public attach(target: Window = window): void {
    if (this.attachedTarget === target) {
      return;
    }
    this.detach();
    this.attachedTarget = target;
    target.addEventListener('keydown', this.handleKeyDown);
    target.addEventListener('keyup', this.handleKeyUp);
    target.addEventListener('blur', this.handleBlur);
  }

  public detach(): void {
    if (!this.attachedTarget) {
      return;
    }
    this.attachedTarget.removeEventListener('keydown', this.handleKeyDown);
    this.attachedTarget.removeEventListener('keyup', this.handleKeyUp);
    this.attachedTarget.removeEventListener('blur', this.handleBlur);
    this.attachedTarget = null;
    this.clearAll();
  }

  public clearAll(): void {
    this.players[1] = createInternalKeys();
    this.players[2] = createInternalKeys();
  }

  public consumePlayerFrame(slot: LocalKeyboardSlot): PlayerInputFrame {
    const state = this.players[slot];
    const frame: PlayerInputFrame = {
      left: state.held.left,
      right: state.held.right,
      up: state.held.up,
      down: state.held.down,
      jumpPressed: state.edgePressed.up,
      downPressed: state.edgePressed.down,
      quickAttackPressed: state.edgePressed.quick,
      heavyAttackPressed: state.edgePressed.heavy,
      specialPressed: state.edgePressed.special,
      dodgePressed: state.edgePressed.dodge,
    };

    state.edgePressed.left = false;
    state.edgePressed.right = false;
    state.edgePressed.up = false;
    state.edgePressed.down = false;
    state.edgePressed.quick = false;
    state.edgePressed.heavy = false;
    state.edgePressed.special = false;
    state.edgePressed.dodge = false;

    return frame;
  }

  /**
   * Programmatic key injection for automated tests without requiring DOM Window events.
   */
  public processKeyEvent(type: 'keydown' | 'keyup', code: string, key = '', repeat = false): boolean {
    if (type === 'keydown' && !repeat && (code === 'F3' || key === 'F3')) {
      this.onDebugToggle?.();
      return true;
    }

    const mapping = this.resolveMapping(code, key);
    if (!mapping) {
      return false;
    }

    const playerState = this.players[mapping.player];
    if (type === 'keydown') {
      if (!repeat && !playerState.held[mapping.action]) {
        playerState.edgePressed[mapping.action] = true;
      }
      playerState.held[mapping.action] = true;
    } else {
      playerState.held[mapping.action] = false;
    }
    return true;
  }

  private resolveMapping(code: string, key: string): KeyMapping | null {
    const direct = CODE_MAPPINGS[code];
    if (direct) {
      return direct;
    }
    const keyFallback = CODE_MAPPINGS[key];
    if (keyFallback) {
      return keyFallback;
    }
    if (key === ';') {
      return { player: 2, action: 'dodge' };
    }
    return null;
  }

  private isInteractiveFormTarget(target: EventTarget | null): boolean {
    if (!(target instanceof HTMLElement)) {
      return false;
    }
    const tag = target.tagName;
    return tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA';
  }

  private readonly handleKeyDown = (event: KeyboardEvent): void => {
    if (event.code === 'F3' || event.key === 'F3') {
      event.preventDefault();
      if (!event.repeat) {
        this.onDebugToggle?.();
      }
      return;
    }

    if (this.isInteractiveFormTarget(event.target)) {
      return;
    }

    const handled = this.processKeyEvent('keydown', event.code, event.key, event.repeat);
    if (handled) {
      event.preventDefault();
    }
  };

  private readonly handleKeyUp = (event: KeyboardEvent): void => {
    const handled = this.processKeyEvent('keyup', event.code, event.key, false);
    if (handled) {
      event.preventDefault();
    }
  };

  private readonly handleBlur = (): void => {
    this.clearAll();
  };
}
