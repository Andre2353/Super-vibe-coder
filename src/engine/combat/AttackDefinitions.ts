import { COMBAT_BALANCE, type BasicAttackBaseConfig } from '../../data/balance';
import type { AttackDefinition, AttackKind } from '../types';

export interface AttackTuningModifiers {
  damageMultiplier?: number;
  kbMultiplier?: number;
  rangeBonus?: number;
  startupDeltaTicks?: number;
  recoveryDeltaTicks?: number;
}

function buildSingleAttack(
  id: AttackKind,
  base: BasicAttackBaseConfig,
  dmgMul: number,
  kbMul: number,
  rangeBonus: number,
  startupDelta: number,
  recoveryDelta: number
): AttackDefinition {
  return {
    id,
    name: base.name,
    aerial: base.aerial,
    startupTicks: Math.max(base.minStartupTicks, base.startupTicks + startupDelta),
    activeTicks: base.activeTicks,
    recoveryTicks: Math.max(base.minRecoveryTicks, base.recoveryTicks + recoveryDelta),
    damage: Math.max(base.minDamage, Math.round(base.damage * dmgMul)),
    baseKB: Math.round(base.baseKB * kbMul),
    kbScaling: Number((base.kbScaling * kbMul).toFixed(2)),
    launchAngle: base.launchAngle,
    hitboxOffset: {
      x: base.hitboxOffset.x + rangeBonus * base.rangeOffsetScale,
      y: base.hitboxOffset.y,
    },
    hitboxSize: {
      width: base.hitboxSize.width + rangeBonus,
      height: base.hitboxSize.height,
    },
    hitstopTicks: base.hitstopTicks,
  };
}

/**
 * Builds the 4 basic attacks from the centralized `COMBAT_BALANCE.basicAttacks`
 * configuration in integer 60 Hz ticks.
 */
export function buildPrototypeAttackSet(
  mods: AttackTuningModifiers = {}
): Record<AttackKind, AttackDefinition> {
  const dmgMul = mods.damageMultiplier ?? 1;
  const kbMul = mods.kbMultiplier ?? 1;
  const rangeBonus = mods.rangeBonus ?? 0;
  const startupDelta = mods.startupDeltaTicks ?? 0;
  const recoveryDelta = mods.recoveryDeltaTicks ?? 0;
  const b = COMBAT_BALANCE.basicAttacks;

  return {
    ground_light: buildSingleAttack('ground_light', b.ground_light, dmgMul, kbMul, rangeBonus, startupDelta, recoveryDelta),
    ground_heavy: buildSingleAttack('ground_heavy', b.ground_heavy, dmgMul, kbMul, rangeBonus, startupDelta, recoveryDelta),
    air_light: buildSingleAttack('air_light', b.air_light, dmgMul, kbMul, rangeBonus, startupDelta, recoveryDelta),
    air_heavy: buildSingleAttack('air_heavy', b.air_heavy, dmgMul, kbMul, rangeBonus, startupDelta, recoveryDelta),
  };
}
