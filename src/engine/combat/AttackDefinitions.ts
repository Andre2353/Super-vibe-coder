import type { AttackDefinition, AttackKind } from '../types';

export interface AttackTuningModifiers {
  damageMultiplier?: number;
  kbMultiplier?: number;
  rangeBonus?: number;
  startupDeltaTicks?: number;
  recoveryDeltaTicks?: number;
}

/**
 * Builds the 4 prototype basic attacks for Phase 2 in integer 60 Hz ticks:
 * - ground_light: quick jab/slash (low startup, low recovery, combo starter)
 * - ground_heavy: heavy Smash strike (higher startup, strong KO scaling, 5-tick hitstop)
 * - air_light: fast aerial slash (crisp active window in midair)
 * - air_heavy: heavy aerial finisher (high knockback, 5-tick hitstop)
 */
export function buildPrototypeAttackSet(
  mods: AttackTuningModifiers = {}
): Record<AttackKind, AttackDefinition> {
  const dmgMul = mods.damageMultiplier ?? 1;
  const kbMul = mods.kbMultiplier ?? 1;
  const rangeBonus = mods.rangeBonus ?? 0;
  const startupDelta = mods.startupDeltaTicks ?? 0;
  const recoveryDelta = mods.recoveryDeltaTicks ?? 0;

  return {
    ground_light: {
      id: 'ground_light',
      name: 'Golpe Rápido Terrestre',
      aerial: false,
      startupTicks: Math.max(2, 4 + startupDelta),
      activeTicks: 4,
      recoveryTicks: Math.max(5, 8 + recoveryDelta),
      damage: Math.max(1, Math.round(6 * dmgMul)),
      baseKB: Math.round(230 * kbMul),
      kbScaling: Number((2.5 * kbMul).toFixed(2)),
      launchAngle: 36,
      hitboxOffset: { x: 40 + rangeBonus * 0.5, y: -42 },
      hitboxSize: { width: 52 + rangeBonus, height: 38 },
      hitstopTicks: 3, // ~50 ms at 60 Hz
    },
    ground_heavy: {
      id: 'ground_heavy',
      name: 'Golpe Forte Terrestre (Smash)',
      aerial: false,
      startupTicks: Math.max(6, 11 + startupDelta),
      activeTicks: 5,
      recoveryTicks: Math.max(12, 18 + recoveryDelta),
      damage: Math.max(2, Math.round(16 * dmgMul)),
      baseKB: Math.round(350 * kbMul),
      kbScaling: Number((6.2 * kbMul).toFixed(2)),
      launchAngle: 42,
      hitboxOffset: { x: 50 + rangeBonus * 0.6, y: -44 },
      hitboxSize: { width: 68 + rangeBonus, height: 48 },
      hitstopTicks: 5, // ~83 ms at 60 Hz
    },
    air_light: {
      id: 'air_light',
      name: 'Ataque Aéreo Rápido',
      aerial: true,
      startupTicks: Math.max(2, 4 + startupDelta),
      activeTicks: 5,
      recoveryTicks: Math.max(6, 9 + recoveryDelta),
      damage: Math.max(1, Math.round(7 * dmgMul)),
      baseKB: Math.round(240 * kbMul),
      kbScaling: Number((2.9 * kbMul).toFixed(2)),
      launchAngle: 38,
      hitboxOffset: { x: 38 + rangeBonus * 0.5, y: -40 },
      hitboxSize: { width: 54 + rangeBonus, height: 42 },
      hitstopTicks: 3, // ~50 ms at 60 Hz
    },
    air_heavy: {
      id: 'air_heavy',
      name: 'Ataque Aéreo Forte',
      aerial: true,
      startupTicks: Math.max(5, 9 + startupDelta),
      activeTicks: 5,
      recoveryTicks: Math.max(10, 15 + recoveryDelta),
      damage: Math.max(2, Math.round(14 * dmgMul)),
      baseKB: Math.round(330 * kbMul),
      kbScaling: Number((5.6 * kbMul).toFixed(2)),
      launchAngle: 32,
      hitboxOffset: { x: 46 + rangeBonus * 0.6, y: -38 },
      hitboxSize: { width: 62 + rangeBonus, height: 46 },
      hitstopTicks: 5, // ~83 ms at 60 Hz
    },
  };
}
