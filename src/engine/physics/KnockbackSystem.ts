import type { FacingDirection, PlayerInputFrame, Vector2 } from '../types';

export const OFFICIAL_KB_MULTIPLIER = 1.15;
export const MIN_HITSTUN_TICKS = 8;
export const MAX_HITSTUN_TICKS = 54;
export const DI_WINDOW_TICKS = 10;
export const MAX_DI_RADIANS_PER_TICK = 0.022; // Max ~12.6 deg total across 10-tick DI window

/**
 * Official Phase 2 knockback speed formula (Section 8.4):
 * launchSpeed = ((move.baseKB + (target.damage * move.kbScaling)) / target.weight) * 1.15
 */
export function calculateLaunchSpeed(
  baseKB: number,
  targetDamage: number,
  kbScaling: number,
  targetWeight: number
): number {
  const safeWeight = Math.max(0.1, Number.isFinite(targetWeight) ? targetWeight : 1);
  const safeDamage = Math.min(999, Math.max(0, Number.isFinite(targetDamage) ? targetDamage : 0));
  return ((baseKB + safeDamage * kbScaling) / safeWeight) * OFFICIAL_KB_MULTIPLIER;
}

/**
 * Converts launch speed + launch angle (degrees) into world velocity with +Y downward:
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
 * Computes deterministic integer hitstun duration proportional to launchSpeed,
 * clamped to avoid infinite or degenerate hitstun.
 */
export function calculateHitstunTicks(launchSpeed: number): number {
  if (!Number.isFinite(launchSpeed) || launchSpeed <= 0) {
    return MIN_HITSTUN_TICKS;
  }
  const scaled = Math.round(launchSpeed * 0.044);
  return Math.min(MAX_HITSTUN_TICKS, Math.max(MIN_HITSTUN_TICKS, scaled));
}

/**
 * Applies bounded Directional Influence (DI) during the initial DI window of hitstun.
 * Rotates the velocity vector slightly toward the player's held directional input
 * without altering launch magnitude (cannot cancel knockback).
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

  // 2D cross product z-component measures perpendicular steering intent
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
