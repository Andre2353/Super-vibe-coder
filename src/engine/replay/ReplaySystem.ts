import {
  decodeInputMask,
  encodeInputMask,
} from '../input/InputManager';
import {
  FIXED_DT,
  type ArenaId,
  type ArenaSelectionId,
  type FighterSlotConfig,
  type PlayerInputFrame,
} from '../types';
import { stepWorldTick } from '../core/GameState';
import { World } from '../core/World';
import { MAX_FIGHTERS, MIN_FIGHTERS } from '../core/TeamConfig';

export const REPLAY_FORMAT_VERSION = '1.0.0' as const;
/** 5 minutes at 60 Hz — compact 8-bit masks keep JSON lightweight for Vercel static/local use. */
export const MAX_REPLAY_TICKS = 18_000;

export interface CompactReplayData {
  version: typeof REPLAY_FORMAT_VERSION;
  seed: number;
  arenaSelection: ArenaSelectionId;
  resolvedArenaId: ArenaId;
  dynamicArenas: boolean;
  friendlyFire: boolean;
  stocks: number;
  fighters: FighterSlotConfig[];
  /** Each entry holds one 8-bit InputManager bitmask per fighter in fixed `slotId` order. */
  ticks: number[][];
  totalTicks: number;
  finalHash: number;
}

export interface ReplayVerificationResult {
  world: World;
  finalHash: number;
  matchesRecordedHash: boolean;
  ticksExecuted: number;
}

interface ActiveRecordingHeader {
  seed: number;
  arenaSelection: ArenaSelectionId;
  resolvedArenaId: ArenaId;
  dynamicArenas: boolean;
  friendlyFire: boolean;
  stocks: number;
  fighters: FighterSlotConfig[];
}

/**
 * Deterministic compact replay recorder (1v1 through 3v3, 2..6 slots).
 * Stores only match header metadata and per-tick 8-bit input bitmasks.
 */
export class ReplayRecorder {
  private recording = false;
  private header: ActiveRecordingHeader | null = null;
  private ticks: number[][] = [];
  private lastReplay: CompactReplayData | null = null;

  public start(world: World): void {
    this.recording = true;
    this.ticks = [];
    this.header = {
      seed: world.seed,
      arenaSelection: world.arenaSelection,
      resolvedArenaId: world.arena.id,
      dynamicArenas: world.dynamicArena.enabled,
      friendlyFire: world.friendlyFire,
      stocks: world.maxStocks,
      fighters: world.getFighterConfigs(),
    };
  }

  public recordTick(inputs: readonly PlayerInputFrame[]): void {
    if (!this.recording || !this.header || this.ticks.length >= MAX_REPLAY_TICKS) {
      return;
    }
    const slotCount = this.header.fighters.length;
    const frameMasks = new Array<number>(slotCount);
    for (let i = 0; i < slotCount; i += 1) {
      const input = inputs[i];
      frameMasks[i] = input ? encodeInputMask(input) & 0xff : 0;
    }
    this.ticks.push(frameMasks);
  }

  public stop(world: World): CompactReplayData | null {
    if (!this.recording || !this.header) {
      this.recording = false;
      return this.lastReplay;
    }

    const replay: CompactReplayData = {
      version: REPLAY_FORMAT_VERSION,
      seed: this.header.seed,
      arenaSelection: this.header.arenaSelection,
      resolvedArenaId: this.header.resolvedArenaId,
      dynamicArenas: this.header.dynamicArenas,
      friendlyFire: this.header.friendlyFire,
      stocks: this.header.stocks,
      fighters: this.header.fighters.map((f) => ({ ...f })),
      ticks: this.ticks.map((row) => [...row]),
      totalTicks: this.ticks.length,
      finalHash: world.getStateHash(),
    };

    this.recording = false;
    this.header = null;
    this.ticks = [];
    this.lastReplay = replay;
    return replay;
  }

  public cancel(): void {
    this.recording = false;
    this.header = null;
    this.ticks = [];
  }

  public isRecording(): boolean {
    return this.recording;
  }

  public getRecordedTicks(): number {
    return this.ticks.length;
  }

  public getLastReplay(): CompactReplayData | null {
    return this.lastReplay;
  }
}

/**
 * Deterministic playback cursor converting recorded 8-bit masks back into edge-triggered frames.
 */
export class ReplayPlayer {
  private replay: CompactReplayData | null = null;
  private cursor = 0;
  private previousMasks: number[] = [];
  private playing = false;

  public load(replay: CompactReplayData): void {
    this.replay = replay;
    this.cursor = 0;
    this.previousMasks = new Array<number>(replay.fighters.length).fill(0);
    this.playing = replay.ticks.length > 0;
  }

  public isPlaying(): boolean {
    return this.playing;
  }

  public getActiveReplay(): CompactReplayData | null {
    return this.replay;
  }

  public getProgress(): { tick: number; total: number } {
    return {
      tick: this.cursor,
      total: this.replay ? this.replay.ticks.length : 0,
    };
  }

  public stop(): void {
    this.playing = false;
    this.cursor = 0;
    this.previousMasks = [];
    this.replay = null;
  }

  public consumeNextTickInputs(): PlayerInputFrame[] | null {
    if (!this.playing || !this.replay || this.cursor >= this.replay.ticks.length) {
      this.playing = false;
      return null;
    }

    const row = this.replay.ticks[this.cursor]!;
    const count = this.replay.fighters.length;
    const frames = new Array<PlayerInputFrame>(count);
    for (let i = 0; i < count; i += 1) {
      const mask = row[i] ?? 0;
      const prev = this.previousMasks[i] ?? 0;
      frames[i] = decodeInputMask(mask, prev);
      this.previousMasks[i] = mask;
    }

    this.cursor += 1;
    if (this.cursor >= this.replay.ticks.length) {
      this.playing = false;
    }
    return frames;
  }
}

export function serializeReplay(replay: CompactReplayData): string {
  return JSON.stringify(replay);
}

export function deserializeReplay(raw: string): CompactReplayData | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }

  if (!parsed || typeof parsed !== 'object') {
    return null;
  }

  const candidate = parsed as Record<string, unknown>;
  if (candidate.version !== REPLAY_FORMAT_VERSION) {
    return null;
  }
  if (typeof candidate.seed !== 'number' || !Number.isFinite(candidate.seed)) {
    return null;
  }
  if (typeof candidate.arenaSelection !== 'string' || typeof candidate.resolvedArenaId !== 'string') {
    return null;
  }
  if (typeof candidate.dynamicArenas !== 'boolean' || typeof candidate.friendlyFire !== 'boolean') {
    return null;
  }
  if (typeof candidate.stocks !== 'number' || !Number.isFinite(candidate.stocks)) {
    return null;
  }
  if (typeof candidate.finalHash !== 'number' || !Number.isFinite(candidate.finalHash)) {
    return null;
  }
  if (
    !Array.isArray(candidate.fighters) ||
    candidate.fighters.length < MIN_FIGHTERS ||
    candidate.fighters.length > MAX_FIGHTERS
  ) {
    return null;
  }
  if (!Array.isArray(candidate.ticks) || candidate.ticks.length > MAX_REPLAY_TICKS) {
    return null;
  }

  const fighters: FighterSlotConfig[] = [];
  for (let i = 0; i < candidate.fighters.length; i += 1) {
    const entry = candidate.fighters[i];
    if (!entry || typeof entry !== 'object') {
      return null;
    }
    const f = entry as Record<string, unknown>;
    if (
      typeof f.slotId !== 'number' ||
      typeof f.characterId !== 'string' ||
      (f.team !== 'blue' && f.team !== 'red') ||
      (f.controlType !== 'human' && f.controlType !== 'cpu')
    ) {
      return null;
    }
    fighters.push(f as unknown as FighterSlotConfig);
  }

  const expectedSlots = fighters.length;
  const ticks: number[][] = [];
  for (let t = 0; t < candidate.ticks.length; t += 1) {
    const row = candidate.ticks[t];
    if (!Array.isArray(row) || row.length !== expectedSlots) {
      return null;
    }
    const cleanRow = new Array<number>(expectedSlots);
    for (let s = 0; s < expectedSlots; s += 1) {
      const value = row[s];
      if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > 255) {
        return null;
      }
      cleanRow[s] = value;
    }
    ticks.push(cleanRow);
  }

  return {
    version: REPLAY_FORMAT_VERSION,
    seed: candidate.seed >>> 0,
    arenaSelection: candidate.arenaSelection as ArenaSelectionId,
    resolvedArenaId: candidate.resolvedArenaId as ArenaId,
    dynamicArenas: candidate.dynamicArenas,
    friendlyFire: candidate.friendlyFire,
    stocks: candidate.stocks,
    fighters,
    ticks,
    totalTicks: ticks.length,
    finalHash: candidate.finalHash >>> 0,
  };
}

/**
 * Headless deterministic verification of a compact replay against its recorded FNV-1a hash.
 */
export function replayMatchDeterministically(
  replay: CompactReplayData
): ReplayVerificationResult {
  const world = new World({
    seed: replay.seed,
    arenaId: replay.arenaSelection,
    fighters: replay.fighters.map((f) => ({ ...f })),
    friendlyFire: replay.friendlyFire,
    dynamicArenas: replay.dynamicArenas,
    stocks: replay.stocks,
  });

  const previousMasks = new Array<number>(replay.fighters.length).fill(0);
  let executed = 0;

  for (let t = 0; t < replay.ticks.length; t += 1) {
    const row = replay.ticks[t]!;
    const frames = new Array<PlayerInputFrame>(replay.fighters.length);
    for (let s = 0; s < replay.fighters.length; s += 1) {
      const mask = row[s] ?? 0;
      frames[s] = decodeInputMask(mask, previousMasks[s] ?? 0);
      previousMasks[s] = mask;
    }
    stepWorldTick(world, frames, FIXED_DT);
    executed += 1;
  }

  const finalHash = world.getStateHash();
  return {
    world,
    finalHash,
    matchesRecordedHash: finalHash === (replay.finalHash >>> 0),
    ticksExecuted: executed,
  };
}
