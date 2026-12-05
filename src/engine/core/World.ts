import { BASTILHA_FLUTUANTE, getArenaById } from '../../data/arenas';
import {
  DEFAULT_P1_ID,
  DEFAULT_P2_ID,
  getFighterProfile,
} from '../../data/roster';
import type {
  ArenaDefinition,
  FacingDirection,
  GameplayEvent,
  MatchOutcome,
  MatchPhase,
  PlayerRuntime,
  PlayerSlot,
  ProjectileRuntime,
  Vector2,
} from '../types';
import { SeededRng } from './SeededRng';

export interface WorldConfig {
  seed?: number;
  arenaId?: ArenaDefinition['id'];
  p1CharacterId?: string;
  p2CharacterId?: string;
  stocks?: number;
}

export const MIN_STOCKS = 1;
export const MAX_STOCKS = 5;
export const DEFAULT_STOCKS = 3;
export const DEFAULT_SEED = 0x53564332; // "SVC2"

export function clampStocks(stocks: number): number {
  if (!Number.isFinite(stocks)) {
    return DEFAULT_STOCKS;
  }
  return Math.min(MAX_STOCKS, Math.max(MIN_STOCKS, Math.round(stocks)));
}

export function createPlayerRuntime(
  slot: PlayerSlot,
  characterId: string,
  spawnPosition: Vector2,
  facing: FacingDirection,
  stocks: number
): PlayerRuntime {
  const profile = getFighterProfile(characterId);
  return {
    id: slot,
    characterId: profile.characterId,
    displayName: profile.displayName,
    profile,
    physics: {
      position: { x: spawnPosition.x, y: spawnPosition.y },
      previousPosition: { x: spawnPosition.x, y: spawnPosition.y },
      velocity: { x: 0, y: 0 },
      grounded: true,
      groundedPlatformId: null,
      facing,
      jumpsRemaining: profile.maxJumps,
      dropThroughTicks: 0,
      fastFalling: false,
    },
    combat: {
      damage: 0,
      stocks,
      hitstunTicks: 0,
      totalHitstunTicks: 0,
      diWindowTicks: 0,
      invulnerabilityTicks: 0,
      dodgeTicksRemaining: 0,
      dodgeCooldownTicks: 0,
      dodgeDirection: { x: facing, y: 0 },
      activeAttack: null,
      activeSpecial: null,
      specialCooldownTicks: 0,
      reflectActiveTicks: 0,
      castFlashTicks: 0,
      lastLaunchVector: { x: 0, y: 0 },
      respawnPlatformTicks: 0,
      respawnCenter: { x: spawnPosition.x, y: spawnPosition.y },
      hurtFlashTicks: 0,
      landSquashTicks: 0,
    },
    buffer: {
      jumpTicks: 0,
      attackKind: null,
      attackTicks: 0,
      specialTicks: 0,
      dodgeTicks: 0,
      lastDownTapTick: -100,
    },
    currentAction: 'idle',
    animationState: 'IDLE',
    stateTicks: 0,
  };
}

export class World {
  public tick = 0;
  public seed: number;
  public rng: SeededRng;
  public arena: ArenaDefinition;
  public maxStocks: number;
  public players: [PlayerRuntime, PlayerRuntime];
  public hitstopTicksRemaining = 0;
  public nextAttackInstanceId = 1;
  public nextProjectileId = 1;
  public readonly hitRegistry = new Map<number, Set<PlayerSlot>>();
  public projectiles: ProjectileRuntime[] = [];
  public phase: MatchPhase = 'fighting';
  public outcome: MatchOutcome = null;
  public winnerId: PlayerSlot | null = null;
  public pendingEvents: GameplayEvent[] = [];

  private p1CharId: string;
  private p2CharId: string;

  constructor(config: WorldConfig = {}) {
    this.seed = config.seed ?? DEFAULT_SEED;
    this.rng = new SeededRng(this.seed);
    this.arena = config.arenaId ? getArenaById(config.arenaId) : BASTILHA_FLUTUANTE;
    this.maxStocks = clampStocks(config.stocks ?? DEFAULT_STOCKS);
    this.p1CharId = config.p1CharacterId ?? DEFAULT_P1_ID;
    this.p2CharId = config.p2CharacterId ?? DEFAULT_P2_ID;

    this.players = this.buildInitialPlayers();
    this.emitEvent({ type: 'match_started', tick: 0, arenaId: this.arena.id });
  }

  public reset(overrides: Partial<WorldConfig> = {}): void {
    if (overrides.seed !== undefined) {
      this.seed = overrides.seed;
    }
    if (overrides.arenaId !== undefined) {
      this.arena = getArenaById(overrides.arenaId);
    }
    if (overrides.stocks !== undefined) {
      this.maxStocks = clampStocks(overrides.stocks);
    }
    if (overrides.p1CharacterId !== undefined) {
      this.p1CharId = overrides.p1CharacterId;
    }
    if (overrides.p2CharacterId !== undefined) {
      this.p2CharId = overrides.p2CharacterId;
    }

    this.tick = 0;
    this.rng = new SeededRng(this.seed);
    this.hitstopTicksRemaining = 0;
    this.nextAttackInstanceId = 1;
    this.nextProjectileId = 1;
    this.hitRegistry.clear();
    this.projectiles = [];
    this.phase = 'fighting';
    this.outcome = null;
    this.winnerId = null;
    this.pendingEvents = [];
    this.players = this.buildInitialPlayers();
    this.emitEvent({ type: 'match_started', tick: 0, arenaId: this.arena.id });
  }

  public setArena(arenaId: ArenaDefinition['id']): void {
    this.reset({ arenaId });
  }

  public allocateProjectileId(): number {
    const id = this.nextProjectileId;
    this.nextProjectileId += 1;
    return id;
  }

  public allocateAttackInstanceId(): number {
    const id = this.nextAttackInstanceId;
    this.nextAttackInstanceId += 1;
    this.hitRegistry.set(id, new Set<PlayerSlot>());
    if (this.hitRegistry.size > 32) {
      const oldestKey = this.hitRegistry.keys().next().value;
      if (oldestKey !== undefined) {
        this.hitRegistry.delete(oldestKey);
      }
    }
    return id;
  }

  public emitEvent(event: GameplayEvent): void {
    this.pendingEvents.push(event);
  }

  public drainEvents(): GameplayEvent[] {
    if (this.pendingEvents.length === 0) {
      return [];
    }
    const events = this.pendingEvents;
    this.pendingEvents = [];
    return events;
  }

  private buildInitialPlayers(): [PlayerRuntime, PlayerRuntime] {
    const spawn1 = this.arena.spawnPoints[0];
    const spawn2 = this.arena.spawnPoints[1];
    const p1 = createPlayerRuntime(1, this.p1CharId, spawn1, 1, this.maxStocks);
    const p2 = createPlayerRuntime(2, this.p2CharId, spawn2, -1, this.maxStocks);

    const mainGround = this.arena.platforms.find(
      (plat) =>
        spawn1.x >= plat.x &&
        spawn1.x <= plat.x + plat.width &&
        Math.abs(spawn1.y - plat.y) <= 2
    );
    if (mainGround) {
      p1.physics.groundedPlatformId = mainGround.id;
    }

    const mainGround2 = this.arena.platforms.find(
      (plat) =>
        spawn2.x >= plat.x &&
        spawn2.x <= plat.x + plat.width &&
        Math.abs(spawn2.y - plat.y) <= 2
    );
    if (mainGround2) {
      p2.physics.groundedPlatformId = mainGround2.id;
    }

    return [p1, p2];
  }
}
