import { HITSTOP_CONFIG, KNOCKBACK_CONFIG } from '../config/CombatConfig';
import type { World } from '../core/World';
import type {
  FacingDirection,
  PlayerInputFrame,
  PlayerRuntime,
  Vector2,
} from '../types';

export const OFFICIAL_KB_MULTIPLIER = KNOCKBACK_CONFIG.OFFICIAL_KB_MULTIPLIER;
export const MIN_HITSTUN_TICKS = KNOCKBACK_CONFIG.MIN_HITSTUN_TICKS;
export const MAX_HITSTUN_TICKS = KNOCKBACK_CONFIG.MAX_HITSTUN_TICKS;
export const DI_WINDOW_TICKS = KNOCKBACK_CONFIG.DI_WINDOW_TICKS;
export const MAX_DI_RADIANS_PER_TICK = KNOCKBACK_CONFIG.MAX_DI_RADIANS_PER_TICK;

/**
 * Non-linear competitive launch speed formula based on:
 * - Base Knockback (BKB)
 * - Target accumulated percentage damage (`targetDamage`)
 * - Knockback Growth / Scaling (`kbScaling`)
 * - Target fighter weight (`targetWeight`, 1.0 = medium / 100)
 * - Incoming move damage (`moveDamage`) for true-combo vs kill-move separation
 */
export function calculateLaunchSpeed(
  baseKB: number,
  targetDamage: number,
  kbScaling: number,
  targetWeight: number,
  moveDamage = 10
): number {
  const safeWeight = Math.max(0.2, Number.isFinite(targetWeight) ? targetWeight : 1);
  const safeDamage = Math.min(
    KNOCKBACK_CONFIG.MAX_PERCENTAGE_DAMAGE,
    Math.max(0, Number.isFinite(targetDamage) ? targetDamage : 0)
  );
  const safeMoveDamage = Math.max(0, Number.isFinite(moveDamage) ? moveDamage : 0);
  const weightScaled = Math.max(20, safeWeight * KNOCKBACK_CONFIG.COMPETITIVE_WEIGHT_PIVOT);
  const weightFactor =
    (2 * KNOCKBACK_CONFIG.COMPETITIVE_WEIGHT_PIVOT) /
    (weightScaled + KNOCKBACK_CONFIG.COMPETITIVE_WEIGHT_PIVOT);
  const damageFactor =
    safeDamage * (1 + safeMoveDamage / KNOCKBACK_CONFIG.MOVE_DAMAGE_SCALING_DIVISOR);
  return baseKB + kbScaling * weightFactor * damageFactor * KNOCKBACK_CONFIG.NONLINEAR_KB_SCALE;
}

/**
 * Converts launch speed + launch angle (degrees) into world velocity (+Y downward):
 * 0 deg = horizontal forward, 90 deg = straight up (-Y).
 */
export function calculateLaunchVector(
  launchSpeed: number,
  angleDegrees: number,
  attackerFacing: FacingDirection
): Vector2 {
  const radians = (angleDegrees * Math.PI) / 180;
  const directionX = Math.cos(radians) * attackerFacing;
  const directionY = -Math.sin(radians);
  return {
    x: directionX * launchSpeed,
    y: directionY * launchSpeed,
  };
}

/**
 * Computes deterministic integer hitstun duration proportional to launchSpeed.
 */
export function calculateHitstunTicks(launchSpeed: number): number {
  if (!Number.isFinite(launchSpeed) || launchSpeed <= 0) {
    return MIN_HITSTUN_TICKS;
  }
  const scaled = Math.round(launchSpeed * KNOCKBACK_CONFIG.HITSTUN_SPEED_COEFFICIENT);
  return Math.min(MAX_HITSTUN_TICKS, Math.max(MIN_HITSTUN_TICKS, scaled));
}

/**
 * Applies bounded Directional Influence (DI) during the initial DI window of hitstun.
 * Rotates velocity slightly toward held directional input without altering launch magnitude.
 */
export function applyDirectionalInfluence(
  velocity: Vector2,
  input: PlayerInputFrame,
  diWindowTicksRemaining: number
): Vector2 {
  if (diWindowTicksRemaining <= 0) {
    return velocity;
  }

  const ix = (input.right ? 1 : 0) - (input.left ? 1 : 0);
  const iy = (input.down ? 1 : 0) - (input.up ? 1 : 0);
  if (ix === 0 && iy === 0) {
    return velocity;
  }

  const speed = Math.hypot(velocity.x, velocity.y);
  if (speed < 1e-3) {
    return velocity;
  }

  const inputLen = Math.hypot(ix, iy);
  const normIx = ix / inputLen;
  const normIy = iy / inputLen;

  const velDirX = velocity.x / speed;
  const velDirY = velocity.y / speed;

  const cross = velDirX * normIy - velDirY * normIx;
  const deltaAngle = Math.max(
    -MAX_DI_RADIANS_PER_TICK,
    Math.min(MAX_DI_RADIANS_PER_TICK, cross * MAX_DI_RADIANS_PER_TICK)
  );

  if (Math.abs(deltaAngle) < 1e-6) {
    return velocity;
  }

  const cosA = Math.cos(deltaAngle);
  const sinA = Math.sin(deltaAngle);
  return {
    x: velocity.x * cosA - velocity.y * sinA,
    y: velocity.x * sinA + velocity.y * cosA,
  };
}

/**
 * Decision 3 Hybrid Hitstop Policy:
 * - Heavy / Lethal KO blows (`isHeavyFinisher && launchSpeed >= 780`) trigger an 8-frame Global Hitstop.
 * - All standard hits trigger a 2..6-frame Local Pair Hitstop ONLY on attacker & defender,
 *   keeping uninvolved fighters in 2v2/3v3 at 60 FPS without stutter and preserving PeerJS sync.
 */
export function applyCompetitiveHitstop(
  world: World,
  attacker: PlayerRuntime | undefined,
  target: PlayerRuntime,
  baseHitstopTicks: number,
  launchSpeed: number,
  isHeavyFinisher: boolean
): number {
  if (isHeavyFinisher && launchSpeed >= HITSTOP_CONFIG.GLOBAL_KO_LAUNCH_SPEED_THRESHOLD) {
    const globalTicks = HITSTOP_CONFIG.GLOBAL_HEAVY_KO_HITSTOP_TICKS;
    world.hitstopTicksRemaining = Math.max(world.hitstopTicksRemaining, globalTicks);
    return globalTicks;
  }

  const localTicks = Math.min(
    HITSTOP_CONFIG.MAX_LOCAL_HITSTOP_TICKS,
    Math.max(HITSTOP_CONFIG.MIN_LOCAL_HITSTOP_TICKS, Math.round(baseHitstopTicks))
  );
  if (attacker) {
    attacker.combat.hitstopTicks = Math.max(attacker.combat.hitstopTicks, localTicks);
  }
  target.combat.hitstopTicks = Math.max(target.combat.hitstopTicks, localTicks);
  return localTicks;
}
