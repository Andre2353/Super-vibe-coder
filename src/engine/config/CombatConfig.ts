import type { AttackKind } from '../types';

/**
 * Centralized competitive combat, knockback, DI, hitstop, respawn,
 * and Samurai indirect fluidity balance constants.
 */
export const INPUT_BUFFER_CONFIG = {
  BUFFER_WINDOW_TICKS: 5,
} as const;

export const KNOCKBACK_CONFIG = {
  OFFICIAL_KB_MULTIPLIER: 1.15,
  COMPETITIVE_WEIGHT_PIVOT: 100,
  MIN_HITSTUN_TICKS: 8,
  MAX_HITSTUN_TICKS: 54,
  HITSTUN_SPEED_COEFFICIENT: 0.044,
  HITSTUN_AIR_DRAG: 1.85,
  HITSTUN_UPWARD_DRAG_SCALE: 0.35,
  DI_WINDOW_TICKS: 10,
  MAX_DI_RADIANS_PER_TICK: 0.022,
  MAX_PERCENTAGE_DAMAGE: 999,
} as const;

export const HITSTOP_CONFIG = {
  MIN_LOCAL_HITSTOP_TICKS: 2,
  MAX_LOCAL_HITSTOP_TICKS: 6,
  GLOBAL_HEAVY_KO_HITSTOP_TICKS: 8,
  GLOBAL_KO_LAUNCH_SPEED_THRESHOLD: 780,
  TEAM_PROJECTILE_MAX_HITSTOP_TICKS: 2,
} as const;

export const SAMURAI_BALANCE_CONFIG: {
  readonly CHARACTER_ID: 'samurai';
  readonly ON_HIT_CANCEL_EARLY_TICKS: number;
  readonly POST_DODGE_ACTIONABLE_EARLY_TICKS: number;
  readonly DEFAULT_RECOVERY_DODGE_CANCEL_RATIO: number;
  readonly SAMURAI_RECOVERY_CANCEL_RATIO: number;
  readonly ATTACK_IMPULSE_X: Readonly<Record<AttackKind, number>>;
} = {
  CHARACTER_ID: 'samurai',
  ON_HIT_CANCEL_EARLY_TICKS: 4,
  POST_DODGE_ACTIONABLE_EARLY_TICKS: 3,
  DEFAULT_RECOVERY_DODGE_CANCEL_RATIO: 0.5,
  SAMURAI_RECOVERY_CANCEL_RATIO: 0.32,
  ATTACK_IMPULSE_X: {
    ground_light: 210,
    ground_heavy: 285,
    air_light: 135,
    air_heavy: 175,
  },
};

export const RESPAWN_CONFIG = {
  INVULNERABILITY_TICKS: 120,
  PLATFORM_DURATION_TICKS: 180,
  HURT_FLASH_TICKS: 8,
  LAND_SQUASH_TICKS: 6,
} as const;
