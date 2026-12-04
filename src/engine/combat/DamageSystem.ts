export const MIN_DAMAGE_PERCENT = 0;
export const MAX_DAMAGE_PERCENT = 999;

export type DamageColorTier = 'low' | 'mid' | 'high' | 'critical';

/**
 * Applies percentage damage strictly clamped to [0%, 999%], rejecting NaN or negatives.
 */
export function applyPercentageDamage(
  currentDamage: number,
  incomingDamage: number
): number {
  const base = Number.isFinite(currentDamage) ? Math.max(MIN_DAMAGE_PERCENT, currentDamage) : 0;
  const delta = Number.isFinite(incomingDamage) ? Math.max(0, incomingDamage) : 0;
  return Math.min(MAX_DAMAGE_PERCENT, base + delta);
}

export function getDamageColorTier(damage: number): DamageColorTier {
  if (damage >= 140) return 'critical';
  if (damage >= 90) return 'high';
  if (damage >= 45) return 'mid';
  return 'low';
}
