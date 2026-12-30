import type { SpriteStateName } from '../types/manifest';
import { SIMULATION_CONFIG } from './config/PhysicsConfig';

export const FIXED_DT = SIMULATION_CONFIG.FIXED_DT;
export const MAX_FRAME_TIME = SIMULATION_CONFIG.MAX_FRAME_DELTA_SECONDS;
export const MAX_CATCHUP_STEPS = SIMULATION_CONFIG.MAX_CATCHUP_STEPS;
export const CANVAS_WIDTH = SIMULATION_CONFIG.CANVAS_LOGICAL_WIDTH;
export const CANVAS_HEIGHT = SIMULATION_CONFIG.CANVAS_LOGICAL_HEIGHT;

export type PlayerSlot = 1 | 2 | 3 | 4 | 5 | 6;
export type TeamId = 'blue' | 'red';
export type ControlType = 'human' | 'cpu';
export type MatchPreset = '1v1' | '2v2' | '3v3';
export type FacingDirection = -1 | 1;

export interface FighterSlotConfig {
  slotId: number; // 0..5 deterministic order
  characterId: string;
  team: TeamId;
  controlType: ControlType;
  humanSlot?: 1 | 2;
  cpuDifficulty?: Exclude<CpuDifficulty, 'off'>;
}

export interface FighterMatchStats {
  kos: number;
  damageDealt: number;
}

export interface Vector2 {
  x: number;
  y: number;
}

export interface AABB {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type AttackKind =
  | 'ground_light'
  | 'ground_heavy'
  | 'air_light'
  | 'air_heavy';

export interface AttackDefinition {
  id: AttackKind;
  name: string;
  aerial: boolean;
  startupTicks: number;
  activeTicks: number;
  recoveryTicks: number;
  damage: number;
  baseKB: number;
  kbScaling: number;
  launchAngle: number;
  hitboxOffset: Vector2;
  hitboxSize: { width: number; height: number };
  hitstopTicks: number;
  multiHit?: boolean;
  /** Optional forward micro-momentum burst applied when the strike begins (e.g. Samurai). */
  attackImpulseX?: number;
  /** Optional tick delta allowing earlier dash/jump/dodge cancel on confirmed hit. */
  onHitCancelEarlyTicks?: number;
  /** Optional landing lag ticks incurred when landing during an aerial attack. */
  landingLagTicks?: number;
}

export interface HurtboxConfig {
  width: number;
  height: number;
  offsetX: number;
  offsetY: number;
}

export type ProjectileArchetype = 'linear' | 'fan' | 'ballistic' | 'homing' | 'zone';

export type ProjectileShape =
  | 'arrow'
  | 'orb'
  | 'wave'
  | 'skull'
  | 'bolt'
  | 'roots'
  | 'pillar'
  | 'dagger'
  | 'flame'
  | 'spear';

export type SpecialBehavior =
  | 'projectile'
  | 'dash_attack'
  | 'shield_dash'
  | 'leap_slam'
  | 'blink_strike';

export type CpuDifficulty = 'off' | 'easy' | 'medium' | 'hard';

export interface ProjectileSpec {
  archetype: ProjectileArchetype;
  shape: ProjectileShape;
  speed: number;
  gravity: number;
  turnRate: number;
  lifeTicks: number;
  width: number;
  height: number;
  count: number;
  spreadDeg: number;
  aimTiltDeg: number;
  maxActivePerPlayer: number;
  clashable: boolean;
  pierce?: boolean;
  tickInterval?: number;
  color: string;
  coreColor: string;
  sfx: 'bow_shot' | 'arcane_cast' | 'special_burst';
}

export interface SpecialMoveDefinition {
  id: string;
  name: string;
  behavior: SpecialBehavior;
  cooldownTicks: number;
  startupTicks: number;
  activeTicks: number;
  recoveryTicks: number;
  damage: number;
  baseKB: number;
  kbScaling: number;
  launchAngle: number;
  hitstopTicks: number;
  hitboxOffset?: Vector2;
  hitboxSize?: { width: number; height: number };
  dashSpeedX?: number;
  dashSpeedY?: number;
  reflectsProjectiles?: boolean;
  blinkDistance?: number;
  projectile?: ProjectileSpec;
}

export interface FighterCombatProfile {
  characterId: string;
  displayName: string;
  archetype: 'agile' | 'zoner' | 'heavy' | 'balanced' | 'aerial';
  isTemporaryFixture?: boolean;
  weight: number;
  groundSpeed: number;
  groundAcceleration: number;
  groundFriction: number;
  airSpeed: number;
  airAcceleration: number;
  airFriction: number;
  gravity: number;
  maxFallSpeed: number;
  fastFallSpeed: number;
  jumpVelocity: number;
  doubleJumpVelocity: number;
  maxJumps: number;
  dodgeSpeed: number;
  dodgeDurationTicks: number;
  dodgeInvulnStartTick: number;
  dodgeInvulnEndTick: number;
  dodgeCooldownTicks: number;
  hurtbox: HurtboxConfig;
  spriteScale: number;
  accentColor: string;
  attacks: Record<AttackKind, AttackDefinition>;
  special: SpecialMoveDefinition;
}

export interface PlayerInputFrame {
  left: boolean;
  right: boolean;
  up: boolean;
  down: boolean;
  jumpPressed: boolean;
  downPressed: boolean;
  quickAttackPressed: boolean;
  heavyAttackPressed: boolean;
  specialPressed: boolean;
  dodgePressed: boolean;
}

export type PlayerAction =
  | 'idle'
  | 'run'
  | 'dash_start'
  | 'dash_pivot'
  | 'jump_up'
  | 'fall'
  | 'fast_fall'
  | 'wall_slide'
  | 'ledge_hang'
  | 'attack'
  | 'special_windup'
  | 'special_active'
  | 'dodge'
  | 'air_dodge'
  | 'hitstun'
  | 'tumble'
  | 'landing_lag'
  | 'respawn'
  | 'ko';

export interface ActiveAttackRuntime {
  instanceId: number;
  attackId: AttackKind;
  tickInMove: number;
  facing: FacingDirection;
  hitConfirmed?: boolean;
  impulseApplied?: boolean;
}

export interface PhysicsState {
  position: Vector2;
  previousPosition: Vector2;
  velocity: Vector2;
  grounded: boolean;
  groundedPlatformId: string | null;
  facing: FacingDirection;
  jumpsRemaining: number;
  dropThroughTicks: number;
  fastFalling: boolean;
  coyoteTicks: number;
  initialDashTicks: number;
  dashPivotTicks: number;
  wallSliding: boolean;
  wallNormalX: -1 | 0 | 1;
  wallJumpLockoutTicks: number;
  grabbedLedgeId: string | null;
  ledgeRegrabCount: number;
  ledgeReleaseCooldownTicks: number;
  ledgeTrumpStunTicks: number;
}

export interface ActiveSpecialRuntime {
  instanceId: number;
  tickInMove: number;
  facing: FacingDirection;
  aimY: -1 | 0 | 1;
  fired: boolean;
}

export interface CombatState {
  damage: number;
  stocks: number;
  /** Per-fighter local hitstop ticks (2..6f) so uninvolved fighters in 3v3 never stutter. */
  hitstopTicks: number;
  hitstunTicks: number;
  totalHitstunTicks: number;
  diWindowTicks: number;
  invulnerabilityTicks: number;
  dodgeTicksRemaining: number;
  dodgeCooldownTicks: number;
  dodgeDirection: Vector2;
  activeAttack: ActiveAttackRuntime | null;
  activeSpecial: ActiveSpecialRuntime | null;
  specialCooldownTicks: number;
  reflectActiveTicks: number;
  castFlashTicks: number;
  lastLaunchVector: Vector2;
  respawnPlatformTicks: number;
  respawnCenter: Vector2;
  hurtFlashTicks: number;
  landSquashTicks: number;
  /** Remaining recovery ticks incurred after landing during an aerial attack. */
  landingLagTicks: number;
  passiveStacks: number;
  passiveTimerTicks: number;
  passiveCooldownTicks: number;
  /** Deterministic anchor position for reactive passives such as Cronomante's Temporal Echo. */
  passiveAnchorX: number;
  passiveAnchorY: number;
}

export interface BufferedActions {
  jumpTicks: number;
  attackKind: ('quick' | 'heavy') | null;
  attackTicks: number;
  specialTicks: number;
  dodgeTicks: number;
  lastDownTapTick: number;
}

export interface PlayerRuntime {
  id: PlayerSlot;
  slotId: number; // 0..5
  team: TeamId;
  controlType: ControlType;
  humanSlot?: 1 | 2;
  cpuDifficulty?: Exclude<CpuDifficulty, 'off'>;
  eliminated: boolean;
  lastHitById: PlayerSlot | null;
  lastHitByTicksRemaining: number;
  lastHazardCause: ArenaHazardCause | null;
  stats: FighterMatchStats;
  characterId: string;
  displayName: string;
  profile: FighterCombatProfile;
  physics: PhysicsState;
  combat: CombatState;
  buffer: BufferedActions;
  currentAction: PlayerAction;
  animationState: SpriteStateName;
  stateTicks: number;
}

export type PlatformKind = 'solid' | 'semisolid';

export interface PlatformDefinition {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  kind: PlatformKind;
  /** Enables lateral wall-slide and wall-jump on this solid structure. */
  wallJumpable?: boolean;
}

export type LedgeSide = 'left' | 'right';

export interface LedgeAnchor {
  id: string;
  platformId: string;
  position: Vector2;
  /** 'left' = left lip of stage (hanging fighter faces +1 toward stage). */
  side: LedgeSide;
}

export interface BlastZone {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export interface ArenaThemePalette {
  skyTop: string;
  skyBottom: string;
  horizonGlow: string;
  farSilhouette: string;
  midArchitecture: string;
  stonePrimary: string;
  stoneHighlight: string;
  stoneShadow: string;
  runeAccent: string;
  ambientParticle: string;
}

export type ArenaId =
  | 'bastilha_flutuante'
  | 'ponte_do_abismo'
  | 'santuario_das_ruinas'
  | 'forja_vulcanica'
  | 'catedral_do_eclipse'
  | 'relicario_das_mares';

export type ArenaSelectionId = ArenaId | 'random';

export type ArenaPowerUpId =
  | 'wind_banner'
  | 'void_anchor'
  | 'solar_relic'
  | 'slag_core'
  | 'creator_prism'
  | 'tide_pearl';

export type ArenaHazardPhase = 'idle' | 'telegraph' | 'active' | 'recover';
export type ArenaHazardCause = 'lava' | 'overheat' | 'pendulum' | 'minion' | 'current' | 'blast';
export type TidePulseState = 'high' | 'low' | 'calm';

export interface NeutralMinionRuntime {
  id: number;
  teamId: null;
  position: Vector2;
  previousPosition: Vector2;
  velocity: Vector2;
  facing: FacingDirection;
  attackCooldownTicks: number;
  parriedTicks: number;
  lifeTicks: number;
  active: boolean;
}

export interface ArenaPowerUpRuntime {
  id: number;
  kind: ArenaPowerUpId;
  position: Vector2;
  lifeTicks: number;
  active: boolean;
}

export interface ActiveArenaBuff {
  kind: ArenaPowerUpId;
  ticksRemaining: number;
}

export interface DynamicArenaState {
  enabled: boolean;
  resolvedArenaId: ArenaId;
  phase: ArenaHazardPhase;
  phaseTicks: number;
  ticksSinceLastKo: number;
  activeTierIndex: number;
  collapsedPlatformIds: string[];
  solidifiedPlatformIds: string[];
  overheatedPlatformIds: string[];
  overheatTelegraphPlatformIds: string[];
  overheatCycleTicks: number;
  glyphPolaritySign: -1 | 1;
  lavaLevelY: number;
  dynamicBlastBottomY: number;
  counterweightAngleRad: number;
  counterweightAngularVel: number;
  windVectorX: number;
  windVectorY: number;
  currentDirectionX: -1 | 1;
  tidePulse: TidePulseState;
  pendulumAngleRad: number;
  pendulumX: number;
  nextEntityId: number;
  powerUpCooldownTicks: number;
  powerUp: ArenaPowerUpRuntime | null;
  minions: NeutralMinionRuntime[];
  minionParryCooldownBySlot: Record<number, number>;
  buffsBySlot: Record<number, ActiveArenaBuff | null>;
}

export interface DynamicArenaHudSummary {
  enabled: boolean;
  hazardName: string;
  phase: ArenaHazardPhase;
  label: string;
  lavaPercent: number;
  minionCount: number;
  minionCountdownSec: number;
  activePowerUpName: string | null;
}

export interface ArenaDefinition {
  id: ArenaId;
  name: string;
  subtitle: string;
  worldWidth: number;
  worldHeight: number;
  cameraBounds: BlastZone;
  cameraZoomLimits?: { min: number; max: number };
  blastZones: BlastZone;
  abyssY?: number;
  spawnPoints: [Vector2, Vector2];
  respawnPoints: [Vector2, Vector2];
  teamSpawnPoints: {
    blue: [Vector2, Vector2, Vector2];
    red: [Vector2, Vector2, Vector2];
  };
  teamRespawnPoints: {
    blue: [Vector2, Vector2, Vector2];
    red: [Vector2, Vector2, Vector2];
  };
  platforms: PlatformDefinition[];
  ledges?: readonly LedgeAnchor[];
  palette: ArenaThemePalette;
}

export interface ProjectileRuntime {
  id: number;
  ownerId: PlayerSlot;
  ownerTeam: TeamId;
  archetype: ProjectileArchetype;
  shape: ProjectileShape;
  position: Vector2;
  previousPosition: Vector2;
  velocity: Vector2;
  width: number;
  height: number;
  damage: number;
  baseKB: number;
  kbScaling: number;
  launchAngle: number;
  hitstopTicks: number;
  gravity: number;
  turnRate: number;
  lifeTicks: number;
  maxLifeTicks: number;
  clashable: boolean;
  pierce: boolean;
  tickInterval: number;
  zoneTickCounter: number;
  reflected: boolean;
  color: string;
  coreColor: string;
  hitTargets: PlayerSlot[];
  active: boolean;
}

export type MatchPhase = 'ready' | 'fighting' | 'paused' | 'finished';
export type MatchOutcome = 'p1_win' | 'p2_win' | 'blue_win' | 'red_win' | 'draw' | null;

export type AudioEventType =
  | 'menu_open'
  | 'select_arena'
  | 'match_start'
  | 'jump'
  | 'double_jump'
  | 'run_step'
  | 'dodge'
  | 'attack_light'
  | 'attack_heavy'
  | 'attack_air'
  | 'hit_light'
  | 'hit_heavy'
  | 'hitstop'
  | 'landing'
  | 'ko_blast'
  | 'respawn'
  | 'victory'
  | 'bow_shot'
  | 'arcane_cast'
  | 'special_burst'
  | 'projectile_hit'
  | 'projectile_clash'
  | 'projectile_reflect'
  | 'ledge_trump'
  | 'hazard_warning'
  | 'powerup_pickup';

export type GameplayEvent =
  | { type: 'match_started'; tick: number; arenaId: ArenaId }
  | { type: 'jump'; tick: number; playerId: PlayerSlot; isDoubleJump: boolean; position: Vector2 }
  | { type: 'wall_jump'; tick: number; playerId: PlayerSlot; wallNormalX: -1 | 1; position: Vector2 }
  | {
      type: 'ledge_grab';
      tick: number;
      playerId: PlayerSlot;
      ledgeId: string;
      trumpedPlayerId: PlayerSlot | null;
      position: Vector2;
    }
  | { type: 'land'; tick: number; playerId: PlayerSlot; impactSpeed: number; position: Vector2 }
  | { type: 'dodge'; tick: number; playerId: PlayerSlot; position: Vector2; direction: FacingDirection }
  | {
      type: 'attack_started';
      tick: number;
      playerId: PlayerSlot;
      attackId: AttackKind;
      aerial: boolean;
      position: Vector2;
      facing: FacingDirection;
    }
  | {
      type: 'special_started';
      tick: number;
      playerId: PlayerSlot;
      specialId: string;
      position: Vector2;
      facing: FacingDirection;
      sfx: 'bow_shot' | 'arcane_cast' | 'special_burst';
    }
  | {
      type: 'projectile_spawned';
      tick: number;
      ownerId: PlayerSlot;
      projectileId: number;
      position: Vector2;
      color: string;
      sfx: 'bow_shot' | 'arcane_cast' | 'special_burst';
    }
  | { type: 'projectile_clashed'; tick: number; projectileId: number; position: Vector2; color: string }
  | { type: 'projectile_reflected'; tick: number; projectileId: number; newOwnerId: PlayerSlot; position: Vector2 }
  | { type: 'projectile_expired'; tick: number; projectileId: number; position: Vector2; color: string }
  | {
      type: 'hit_landed';
      tick: number;
      attackerId: PlayerSlot;
      targetId: PlayerSlot;
      attackId: AttackKind | 'special' | 'projectile';
      damageDealt: number;
      resultingDamage: number;
      launchSpeed: number;
      launchVector: Vector2;
      hitstopTicks: number;
      contactPoint: Vector2;
    }
  | {
      type: 'ko';
      tick: number;
      playerId: PlayerSlot;
      stocksRemaining: number;
      position: Vector2;
      blastDirection: Vector2;
      killerId?: PlayerSlot | null;
      cause?: ArenaHazardCause;
    }
  | { type: 'respawn'; tick: number; playerId: PlayerSlot; position: Vector2 }
  | { type: 'hazard_warning'; tick: number; arenaId: ArenaId }
  | {
      type: 'powerup_pickup';
      tick: number;
      playerId: PlayerSlot;
      kind: ArenaPowerUpId;
      position: Vector2;
    }
  | {
      type: 'match_ended';
      tick: number;
      outcome: Exclude<MatchOutcome, null>;
      winnerId: PlayerSlot | null;
      winnerTeam: TeamId | null;
    };

export interface PlayerHudSnapshot {
  id: PlayerSlot;
  slotId: number;
  team: TeamId;
  controlType: ControlType;
  eliminated: boolean;
  kos: number;
  damageDealt: number;
  characterId: string;
  displayName: string;
  portraitUrl: string;
  damage: number;
  stocks: number;
  maxStocks: number;
  currentAction: PlayerAction;
  invulnerable: boolean;
  specialName: string;
  specialCooldownTicks: number;
  specialMaxCooldownTicks: number;
  activeProjectiles: number;
  maxProjectiles: number;
  isCpu: boolean;
  passiveName: string;
  passiveStacks: number;
}

export interface MatchHudSnapshot {
  tick: number;
  phase: MatchPhase;
  outcome: MatchOutcome;
  winnerId: PlayerSlot | null;
  winnerTeam: TeamId | null;
  friendlyFire: boolean;
  arenaId: ArenaId;
  arenaName: string;
  debugEnabled: boolean;
  fps: number;
  cpuDifficulty: CpuDifficulty;
  dynamicArenas?: boolean;
  dynamicArena?: DynamicArenaHudSummary;
  players: PlayerHudSnapshot[];
}
