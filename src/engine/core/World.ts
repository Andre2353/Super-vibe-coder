import { BASTILHA_FLUTUANTE, resolveArenaSelection } from '../../data/arenas';
import {
  DEFAULT_P1_ID,
  DEFAULT_P2_ID,
  getFighterProfile,
} from '../../data/roster';
import { LOCOMOTION_CONFIG } from '../config/PhysicsConfig';
import { createInitialDynamicArenaState } from '../arena/DynamicArenaSystem';
import type {
  ArenaDefinition,
  ArenaSelectionId,
  DynamicArenaState,
  FacingDirection,
  FighterSlotConfig,
  GameplayEvent,
  MatchOutcome,
  MatchPhase,
  PlayerRuntime,
  PlayerSlot,
  ProjectileRuntime,
  TeamId,
  Vector2,
} from '../types';
import { computeWorldStateHash, SeededRng } from './SeededRng';
import {
  MAX_FIGHTERS,
  MIN_FIGHTERS,
  resolveFighterSpawnPoint,
} from './TeamConfig';

export interface WorldConfig {
  seed?: number;
  arenaId?: ArenaSelectionId;
  p1CharacterId?: string;
  p2CharacterId?: string;
  fighters?: FighterSlotConfig[];
  friendlyFire?: boolean;
  dynamicArenas?: boolean;
  stocks?: number;
}

export const MIN_STOCKS = 1;
export const MAX_STOCKS = 5;
export const DEFAULT_STOCKS = 3;
export const DEFAULT_SEED = 0x53564333; // "SVC3"

export function clampStocks(stocks: number): number {
  if (!Number.isFinite(stocks)) {
    return DEFAULT_STOCKS;
  }
  return Math.min(MAX_STOCKS, Math.max(MIN_STOCKS, Math.round(stocks)));
}

export function createPlayerRuntime(
  cfg: FighterSlotConfig,
  slotNumber: PlayerSlot,
  spawnPosition: Vector2,
  facing: FacingDirection,
  stocks: number
): PlayerRuntime {
  const profile = getFighterProfile(cfg.characterId);
  return {
    id: slotNumber,
    slotId: cfg.slotId,
    team: cfg.team,
    controlType: cfg.controlType,
    humanSlot: cfg.humanSlot,
    cpuDifficulty: cfg.cpuDifficulty,
    eliminated: false,
    lastHitById: null,
    lastHitByTicksRemaining: 0,
    lastHazardCause: null,
    stats: { kos: 0, damageDealt: 0 },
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
      coyoteTicks: LOCOMOTION_CONFIG.COYOTE_TIME_TICKS,
      initialDashTicks: 0,
      dashPivotTicks: 0,
      wallSliding: false,
      wallNormalX: 0,
      wallJumpLockoutTicks: 0,
      grabbedLedgeId: null,
      ledgeRegrabCount: 0,
      ledgeReleaseCooldownTicks: 0,
      ledgeTrumpStunTicks: 0,
    },
    combat: {
      damage: 0,
      stocks,
      hitstopTicks: 0,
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
      landingLagTicks: 0,
      passiveStacks: 0,
      passiveTimerTicks: 0,
      passiveCooldownTicks: 0,
      passiveAnchorX: spawnPosition.x,
      passiveAnchorY: spawnPosition.y,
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
    animationState: 'idle',
    stateTicks: 0,
  };
}

export class World {
  public tick = 0;
  public seed: number;
  public rng: SeededRng;
  public arenaSelection: ArenaSelectionId;
  public arena: ArenaDefinition;
  public maxStocks: number;
  public friendlyFire: boolean;
  public players: [PlayerRuntime, PlayerRuntime, ...PlayerRuntime[]];
  /** Global hitstop freeze counter (8f reserved strictly for lethal/heavy KO blows). */
  public hitstopTicksRemaining = 0;
  public nextAttackInstanceId = 1;
  public nextProjectileId = 1;
  public readonly hitRegistry = new Map<number, Set<PlayerSlot>>();
  public projectiles: ProjectileRuntime[] = [];
  public phase: MatchPhase = 'fighting';
  public outcome: MatchOutcome = null;
  public winnerId: PlayerSlot | null = null;
  public winnerTeam: TeamId | null = null;
  public dynamicArena: DynamicArenaState;
  public pendingEvents: GameplayEvent[] = [];

  private fighterConfigs: FighterSlotConfig[];

  public constructor(config: WorldConfig = {}) {
    this.seed = config.seed ?? DEFAULT_SEED;
    this.rng = new SeededRng(this.seed);
    this.arenaSelection = config.arenaId ?? BASTILHA_FLUTUANTE.id;
    this.arena = resolveArenaSelection(this.arenaSelection, this.rng);
    this.maxStocks = clampStocks(config.stocks ?? DEFAULT_STOCKS);
    this.friendlyFire = config.friendlyFire ?? false;
    this.dynamicArena = createInitialDynamicArenaState(config.dynamicArenas ?? false, this.arena);
    this.fighterConfigs = resolveInitialConfigs(config);

    this.players = this.buildInitialPlayers();
    this.emitEvent({ type: 'match_started', tick: 0, arenaId: this.arena.id });
  }

  public get fighters(): PlayerRuntime[] {
    return this.players;
  }

  public getFighterConfigs(): FighterSlotConfig[] {
    return this.fighterConfigs.map((cfg) => ({ ...cfg }));
  }

  public getPlayerById(id: PlayerSlot): PlayerRuntime | undefined {
    return this.players.find((p) => p.id === id);
  }

  public getStateHash(): number {
    return computeWorldStateHash(this);
  }

  public reset(overrides: Partial<WorldConfig> = {}): void {
    if (overrides.seed !== undefined) {
      this.seed = overrides.seed;
    }
    if (overrides.arenaId !== undefined) {
      this.arenaSelection = overrides.arenaId;
    }
    if (overrides.stocks !== undefined) {
      this.maxStocks = clampStocks(overrides.stocks);
    }
    if (overrides.friendlyFire !== undefined) {
      this.friendlyFire = overrides.friendlyFire;
    }
    const nextDynamicEnabled =
      overrides.dynamicArenas !== undefined
        ? overrides.dynamicArenas
        : this.dynamicArena.enabled;
    if (overrides.fighters !== undefined) {
      this.fighterConfigs = sanitizeFighterConfigs(overrides.fighters);
    } else if (overrides.p1CharacterId !== undefined || overrides.p2CharacterId !== undefined) {
      if (overrides.p1CharacterId !== undefined && this.fighterConfigs[0]) {
        this.fighterConfigs[0] = { ...this.fighterConfigs[0], characterId: overrides.p1CharacterId };
      }
      if (overrides.p2CharacterId !== undefined && this.fighterConfigs[1]) {
        this.fighterConfigs[1] = { ...this.fighterConfigs[1], characterId: overrides.p2CharacterId };
      }
    }

    this.tick = 0;
    this.rng = new SeededRng(this.seed);
    this.arena = resolveArenaSelection(this.arenaSelection, this.rng);
    this.hitstopTicksRemaining = 0;
    this.nextAttackInstanceId = 1;
    this.nextProjectileId = 1;
    this.hitRegistry.clear();
    this.projectiles = [];
    this.phase = 'fighting';
    this.outcome = null;
    this.winnerId = null;
    this.winnerTeam = null;
    this.dynamicArena = createInitialDynamicArenaState(nextDynamicEnabled, this.arena);
    this.pendingEvents = [];
    this.players = this.buildInitialPlayers();
    this.emitEvent({ type: 'match_started', tick: 0, arenaId: this.arena.id });
  }

  public setArena(arenaId: ArenaSelectionId): void {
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
    if (this.hitRegistry.size > 96) {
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

  private buildInitialPlayers(): [PlayerRuntime, PlayerRuntime, ...PlayerRuntime[]] {
    const total = this.fighterConfigs.length;
    const teamCounters: Record<TeamId, number> = { blue: 0, red: 0 };

    const built = this.fighterConfigs.map((cfg, idx) => {
      const slotNumber = (idx + 1) as PlayerSlot;
      const indexInTeam = teamCounters[cfg.team];
      teamCounters[cfg.team] += 1;

      const spawn = resolveFighterSpawnPoint(this.arena, cfg.team, indexInTeam, total);
      const facing: FacingDirection = cfg.team === 'blue' ? 1 : -1;
      const player = createPlayerRuntime(cfg, slotNumber, spawn, facing, this.maxStocks);

      const groundPlat = this.arena.platforms.find(
        (plat) =>
          spawn.x >= plat.x &&
          spawn.x <= plat.x + plat.width &&
          Math.abs(spawn.y - plat.y) <= 2
      );
      if (groundPlat) {
        player.physics.groundedPlatformId = groundPlat.id;
      }

      return player;
    });
    return built as [PlayerRuntime, PlayerRuntime, ...PlayerRuntime[]];
  }
}

function resolveInitialConfigs(config: WorldConfig): FighterSlotConfig[] {
  if (config.fighters && config.fighters.length >= MIN_FIGHTERS) {
    return sanitizeFighterConfigs(config.fighters);
  }
  return [
    {
      slotId: 0,
      characterId: config.p1CharacterId ?? DEFAULT_P1_ID,
      team: 'blue',
      controlType: 'human',
      humanSlot: 1,
    },
    {
      slotId: 1,
      characterId: config.p2CharacterId ?? DEFAULT_P2_ID,
      team: 'red',
      controlType: 'human',
      humanSlot: 2,
    },
  ];
}

function sanitizeFighterConfigs(configs: readonly FighterSlotConfig[]): FighterSlotConfig[] {
  const ordered = [...configs].sort((a, b) => a.slotId - b.slotId).slice(0, MAX_FIGHTERS);
  return ordered.map((cfg, idx) => ({
    ...cfg,
    slotId: idx,
  }));
}
