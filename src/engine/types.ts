import type { SpriteStateName } from '../types/manifest';

export const FIXED_DT = 1 / 60;
export const MAX_FRAME_TIME = 0.25;
export const MAX_CATCHUP_STEPS = 15;
export const CANVAS_WIDTH = 1280;
export const CANVAS_HEIGHT = 720;

export type PlayerSlot = 1 | 2;
export type FacingDirection = -1 | 1;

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
}

export interface HurtboxConfig {
  width: number;
  height: number;
  offsetX: number;
  offsetY: number;
}

export interface FighterCombatProfile {
  characterId: string;
  displayName: string;
  isTemporaryFixture: boolean;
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
  | 'jump'
  | 'fall'
  | 'attack'
  | 'dodge'
  | 'hitstun'
  | 'respawn'
  | 'ko';

export interface ActiveAttackRuntime {
  instanceId: number;
  attackId: AttackKind;
  tickInMove: number;
  facing: FacingDirection;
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
}

export interface CombatState {
  damage: number;
  stocks: number;
  hitstunTicks: number;
  totalHitstunTicks: number;
  diWindowTicks: number;
  invulnerabilityTicks: number;
  dodgeTicksRemaining: number;
  dodgeCooldownTicks: number;
  dodgeDirection: Vector2;
  activeAttack: ActiveAttackRuntime | null;
  lastLaunchVector: Vector2;
  respawnPlatformTicks: number;
  respawnCenter: Vector2;
  hurtFlashTicks: number;
  landSquashTicks: number;
}

export interface BufferedActions {
  jumpTicks: number;
  attackKind: ('quick' | 'heavy') | null;
  attackTicks: number;
  dodgeTicks: number;
  lastDownTapTick: number;
}

export interface PlayerRuntime {
  id: PlayerSlot;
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

export interface ArenaDefinition {
  id: 'bastilha_flutuante' | 'ponte_do_abismo';
  name: string;
  subtitle: string;
  worldWidth: number;
  worldHeight: number;
  cameraBounds: BlastZone;
  blastZones: BlastZone;
  spawnPoints: [Vector2, Vector2];
  respawnPoints: [Vector2, Vector2];
  platforms: PlatformDefinition[];
  palette: ArenaThemePalette;
}

export interface ProjectilePlaceholder {
  id: number;
  ownerId: PlayerSlot;
  position: Vector2;
  velocity: Vector2;
  hitbox: AABB;
  active: boolean;
}

export type MatchPhase = 'ready' | 'fighting' | 'paused' | 'finished';
export type MatchOutcome = 'p1_win' | 'p2_win' | 'draw' | null;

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
  | 'victory';

export type GameplayEvent =
  | { type: 'match_started'; tick: number; arenaId: ArenaDefinition['id'] }
  | { type: 'jump'; tick: number; playerId: PlayerSlot; isDoubleJump: boolean; position: Vector2 }
  | { type: 'land'; tick: number; playerId: PlayerSlot; impactSpeed: number; position: Vector2 }
  | { type: 'dodge'; tick: number; playerId: PlayerSlot; position: Vector2; direction: FacingDirection }
  | { type: 'attack_started'; tick: number; playerId: PlayerSlot; attackId: AttackKind; aerial: boolean; position: Vector2; facing: FacingDirection }
  | {
      type: 'hit_landed';
      tick: number;
      attackerId: PlayerSlot;
      targetId: PlayerSlot;
      attackId: AttackKind;
      damageDealt: number;
      resultingDamage: number;
      launchSpeed: number;
      launchVector: Vector2;
      hitstopTicks: number;
      contactPoint: Vector2;
    }
  | { type: 'ko'; tick: number; playerId: PlayerSlot; stocksRemaining: number; position: Vector2; blastDirection: Vector2 }
  | { type: 'respawn'; tick: number; playerId: PlayerSlot; position: Vector2 }
  | { type: 'match_ended'; tick: number; outcome: Exclude<MatchOutcome, null>; winnerId: PlayerSlot | null };

export interface PlayerHudSnapshot {
  id: PlayerSlot;
  characterId: string;
  displayName: string;
  portraitUrl: string;
  damage: number;
  stocks: number;
  maxStocks: number;
  currentAction: PlayerAction;
  invulnerable: boolean;
}

export interface MatchHudSnapshot {
  tick: number;
  phase: MatchPhase;
  outcome: MatchOutcome;
  winnerId: PlayerSlot | null;
  arenaId: ArenaDefinition['id'];
  arenaName: string;
  debugEnabled: boolean;
  fps: number;
  players: [PlayerHudSnapshot, PlayerHudSnapshot];
}
