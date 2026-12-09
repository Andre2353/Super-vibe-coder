import type { AttackKind, Vector2 } from '../engine/types';

export interface BasicAttackBaseConfig {
  readonly name: string;
  readonly aerial: boolean;
  readonly startupTicks: number;
  readonly activeTicks: number;
  readonly recoveryTicks: number;
  readonly minStartupTicks: number;
  readonly minRecoveryTicks: number;
  readonly damage: number;
  readonly minDamage: number;
  readonly baseKB: number;
  readonly kbScaling: number;
  readonly launchAngle: number;
  readonly hitboxOffset: Vector2;
  readonly rangeOffsetScale: number;
  readonly hitboxSize: { readonly width: number; readonly height: number };
  readonly hitstopTicks: number;
}

export interface FighterAttackModBalance {
  readonly damageMultiplier?: number;
  readonly kbMultiplier?: number;
  readonly rangeBonus?: number;
  readonly startupDeltaTicks?: number;
  readonly recoveryDeltaTicks?: number;
}

export interface ProjectileBalanceOverride {
  readonly speed?: number;
  readonly gravity?: number;
  readonly turnRate?: number;
  readonly lifeTicks?: number;
  readonly width?: number;
  readonly height?: number;
  readonly maxActivePerPlayer?: number;
  readonly tickInterval?: number;
}

export interface SpecialBalanceOverride {
  readonly cooldownTicks: number;
  readonly startupTicks: number;
  readonly activeTicks: number;
  readonly recoveryTicks: number;
  readonly damage: number;
  readonly baseKB: number;
  readonly kbScaling: number;
  readonly hitstopTicks: number;
  readonly hitboxOffset?: Vector2;
  readonly hitboxSize?: { readonly width: number; readonly height: number };
  readonly dashSpeedX?: number;
  readonly dashSpeedY?: number;
  readonly blinkDistance?: number;
  readonly projectile?: ProjectileBalanceOverride;
}

export interface FighterBalanceEntry {
  readonly groundSpeed: number;
  readonly airSpeed: number;
  readonly attackMods: FighterAttackModBalance;
  readonly special: SpecialBalanceOverride;
}

/**
 * Centralized Combat & Physics Balance Configuration (v2.2 Rebalance Patch).
 * Adjust global basic attacks, hitstop windows, drop-through feel, and special
 * mechanics in one place for fast iteration.
 */
export const COMBAT_BALANCE = {
  version: '2.2.0',
  platformDropThrough: {
    guardTicks: 13, // ~217ms at 60 Hz (150-250ms window)
    nudgePx: 4, // Clears ground-snapping surface epsilon
    initialVy: 185,
  },
  specialMechanics: {
    blinkAmbushRange: 275,
    blinkInvulnTicks: 6,
    dashRecoveryBrake: 0.42,
    leapSlamDownSpeed: 740,
    leapSlamGroundBrake: 0.35,
  },
  basicAttacks: {
    ground_light: {
      name: 'Golpe Rápido Terrestre',
      aerial: false,
      startupTicks: 5,
      activeTicks: 4,
      recoveryTicks: 10,
      minStartupTicks: 3,
      minRecoveryTicks: 6,
      damage: 5,
      minDamage: 1,
      baseKB: 195,
      kbScaling: 2.1,
      launchAngle: 36,
      hitboxOffset: { x: 36, y: -42 },
      rangeOffsetScale: 0.45,
      hitboxSize: { width: 46, height: 34 },
      hitstopTicks: 2, // ~33ms at 60 Hz
    },
    ground_heavy: {
      name: 'Golpe Forte Terrestre (Smash)',
      aerial: false,
      startupTicks: 12,
      activeTicks: 5,
      recoveryTicks: 15,
      minStartupTicks: 7,
      minRecoveryTicks: 11,
      damage: 12,
      minDamage: 2,
      baseKB: 305,
      kbScaling: 4.8,
      launchAngle: 42,
      hitboxOffset: { x: 44, y: -44 },
      rangeOffsetScale: 0.45,
      hitboxSize: { width: 58, height: 42 },
      hitstopTicks: 3, // ~50ms at 60 Hz
    },
    air_light: {
      name: 'Ataque Aéreo Rápido',
      aerial: true,
      startupTicks: 5,
      activeTicks: 4,
      recoveryTicks: 11,
      minStartupTicks: 3,
      minRecoveryTicks: 7,
      damage: 5,
      minDamage: 1,
      baseKB: 200,
      kbScaling: 2.3,
      launchAngle: 38,
      hitboxOffset: { x: 34, y: -40 },
      rangeOffsetScale: 0.45,
      hitboxSize: { width: 48, height: 36 },
      hitstopTicks: 2, // ~33ms at 60 Hz
    },
    air_heavy: {
      name: 'Ataque Aéreo Forte',
      aerial: true,
      startupTicks: 11,
      activeTicks: 5,
      recoveryTicks: 17,
      minStartupTicks: 7,
      minRecoveryTicks: 12,
      damage: 11,
      minDamage: 2,
      baseKB: 280,
      kbScaling: 4.4,
      launchAngle: 32,
      hitboxOffset: { x: 40, y: -38 },
      rangeOffsetScale: 0.45,
      hitboxSize: { width: 54, height: 40 },
      hitstopTicks: 4, // ~67ms at 60 Hz
    },
  } satisfies Record<AttackKind, BasicAttackBaseConfig>,
} as const;

/**
 * Calibrated roster-wide nerf & pacing balance table (16 fighters).
 * Reduces burst damage by 23-30%, increases cooldowns & punish windows,
 * and tightens oversized hitboxes while preserving every fighter's core identity.
 */
export const FIGHTER_BALANCE: Readonly<Record<string, FighterBalanceEntry>> = {
  elfo: {
    groundSpeed: 415,
    airSpeed: 360,
    attackMods: {
      damageMultiplier: 0.96,
      kbMultiplier: 0.98,
      rangeBonus: 6,
      startupDeltaTicks: 0,
      recoveryDeltaTicks: -1,
    },
    special: {
      cooldownTicks: 52,
      startupTicks: 7,
      activeTicks: 4,
      recoveryTicks: 11,
      damage: 7,
      baseKB: 230,
      kbScaling: 3.1,
      hitstopTicks: 2,
      projectile: {
        speed: 780,
        lifeTicks: 58,
        width: 24,
        height: 10,
        maxActivePerPlayer: 3,
      },
    },
  },
  mago: {
    groundSpeed: 350,
    airSpeed: 320,
    attackMods: {
      damageMultiplier: 0.92,
      kbMultiplier: 0.96,
      rangeBonus: 6,
    },
    special: {
      cooldownTicks: 62,
      startupTicks: 8,
      activeTicks: 4,
      recoveryTicks: 11,
      damage: 11,
      baseKB: 265,
      kbScaling: 3.7,
      hitstopTicks: 3,
      projectile: {
        speed: 430,
        turnRate: 2.1,
        lifeTicks: 96,
        width: 22,
        height: 22,
      },
    },
  },
  demonio: {
    groundSpeed: 375,
    airSpeed: 355,
    attackMods: {
      damageMultiplier: 1.0,
      kbMultiplier: 1.0,
      rangeBonus: 6,
    },
    special: {
      cooldownTicks: 66,
      startupTicks: 10,
      activeTicks: 4,
      recoveryTicks: 13,
      damage: 12,
      baseKB: 275,
      kbScaling: 3.8,
      hitstopTicks: 3,
      projectile: {
        speed: 620,
        lifeTicks: 60,
        width: 24,
        height: 24,
      },
    },
  },
  barbaro: {
    groundSpeed: 340,
    airSpeed: 295,
    attackMods: {
      damageMultiplier: 1.06,
      kbMultiplier: 1.03,
      rangeBonus: 5,
      startupDeltaTicks: 1,
      recoveryDeltaTicks: 1,
    },
    special: {
      cooldownTicks: 72,
      startupTicks: 9,
      activeTicks: 11,
      recoveryTicks: 14,
      damage: 14,
      baseKB: 315,
      kbScaling: 4.5,
      hitstopTicks: 4,
      hitboxOffset: { x: 32, y: -38 },
      hitboxSize: { width: 62, height: 52 },
      dashSpeedX: 580,
    },
  },
  arqueiro: {
    groundSpeed: 385,
    airSpeed: 335,
    attackMods: {
      damageMultiplier: 0.92,
      kbMultiplier: 0.94,
      rangeBonus: 4,
    },
    special: {
      cooldownTicks: 56,
      startupTicks: 9,
      activeTicks: 4,
      recoveryTicks: 11,
      damage: 11,
      baseKB: 260,
      kbScaling: 3.7,
      hitstopTicks: 3,
      projectile: {
        speed: 800,
        lifeTicks: 82,
        width: 28,
        height: 10,
        maxActivePerPlayer: 2,
      },
    },
  },
  cavalheiro: {
    groundSpeed: 350,
    airSpeed: 305,
    attackMods: {
      damageMultiplier: 1.0,
      kbMultiplier: 1.0,
      rangeBonus: 5,
    },
    special: {
      cooldownTicks: 68,
      startupTicks: 7,
      activeTicks: 12,
      recoveryTicks: 13,
      damage: 10,
      baseKB: 260,
      kbScaling: 3.6,
      hitstopTicks: 3,
      hitboxOffset: { x: 28, y: -40 },
      hitboxSize: { width: 50, height: 58 },
      dashSpeedX: 500,
    },
  },
  samurai: {
    groundSpeed: 395,
    airSpeed: 340,
    attackMods: {
      damageMultiplier: 0.98,
      kbMultiplier: 1.0,
      rangeBonus: 8,
      startupDeltaTicks: 0,
    },
    special: {
      cooldownTicks: 68,
      startupTicks: 8,
      activeTicks: 8,
      recoveryTicks: 13,
      damage: 13,
      baseKB: 300,
      kbScaling: 4.4,
      hitstopTicks: 4,
      hitboxOffset: { x: 44, y: -40 },
      hitboxSize: { width: 76, height: 44 },
      dashSpeedX: 680,
    },
  },
  bruxo: {
    groundSpeed: 350,
    airSpeed: 320,
    attackMods: {
      damageMultiplier: 0.94,
      kbMultiplier: 0.96,
      rangeBonus: 5,
    },
    special: {
      cooldownTicks: 66,
      startupTicks: 10,
      activeTicks: 4,
      recoveryTicks: 12,
      damage: 11,
      baseKB: 265,
      kbScaling: 3.6,
      hitstopTicks: 3,
      projectile: {
        speed: 820,
        lifeTicks: 50,
        width: 32,
        height: 12,
      },
    },
  },
  druida: {
    groundSpeed: 360,
    airSpeed: 325,
    attackMods: {
      damageMultiplier: 0.95,
      kbMultiplier: 0.96,
      rangeBonus: 5,
    },
    special: {
      cooldownTicks: 90,
      startupTicks: 10,
      activeTicks: 4,
      recoveryTicks: 13,
      damage: 9,
      baseKB: 265,
      kbScaling: 3.3,
      hitstopTicks: 2,
      projectile: {
        lifeTicks: 126,
        width: 66,
        height: 42,
        maxActivePerPlayer: 1,
        tickInterval: 30,
      },
    },
  },
  ogro: {
    groundSpeed: 305,
    airSpeed: 265,
    attackMods: {
      damageMultiplier: 1.12,
      kbMultiplier: 1.06,
      rangeBonus: 7,
      startupDeltaTicks: 2,
      recoveryDeltaTicks: 1,
    },
    special: {
      cooldownTicks: 78,
      startupTicks: 10,
      activeTicks: 13,
      recoveryTicks: 14,
      damage: 17,
      baseKB: 335,
      kbScaling: 4.9,
      hitstopTicks: 4,
      hitboxOffset: { x: 18, y: -26 },
      hitboxSize: { width: 96, height: 62 },
      dashSpeedX: 280,
      dashSpeedY: -500,
    },
  },
  elfo_negro: {
    groundSpeed: 410,
    airSpeed: 350,
    attackMods: {
      damageMultiplier: 0.94,
      kbMultiplier: 0.94,
      startupDeltaTicks: 0,
      recoveryDeltaTicks: 0,
    },
    special: {
      cooldownTicks: 54,
      startupTicks: 7,
      activeTicks: 4,
      recoveryTicks: 10,
      damage: 7,
      baseKB: 215,
      kbScaling: 2.8,
      hitstopTicks: 2,
      projectile: {
        speed: 800,
        lifeTicks: 44,
        width: 20,
        height: 10,
        maxActivePerPlayer: 3,
      },
    },
  },
  paladino: {
    groundSpeed: 340,
    airSpeed: 295,
    attackMods: {
      damageMultiplier: 1.02,
      kbMultiplier: 1.0,
      rangeBonus: 6,
    },
    special: {
      cooldownTicks: 88,
      startupTicks: 11,
      activeTicks: 4,
      recoveryTicks: 13,
      damage: 12,
      baseKB: 290,
      kbScaling: 4.2,
      hitstopTicks: 4,
      projectile: {
        lifeTicks: 78,
        width: 50,
        height: 126,
        tickInterval: 28,
      },
    },
  },
  monge: {
    groundSpeed: 390,
    airSpeed: 345,
    attackMods: {
      damageMultiplier: 0.97,
      kbMultiplier: 0.98,
      startupDeltaTicks: 0,
    },
    special: {
      cooldownTicks: 58,
      startupTicks: 8,
      activeTicks: 4,
      recoveryTicks: 11,
      damage: 10,
      baseKB: 265,
      kbScaling: 3.5,
      hitstopTicks: 3,
      projectile: {
        speed: 650,
        lifeTicks: 48,
        width: 22,
        height: 44,
      },
    },
  },
  assassino: {
    groundSpeed: 420,
    airSpeed: 360,
    attackMods: {
      damageMultiplier: 0.95,
      kbMultiplier: 0.94,
      startupDeltaTicks: 0,
      recoveryDeltaTicks: -1,
    },
    special: {
      cooldownTicks: 76,
      startupTicks: 8,
      activeTicks: 7,
      recoveryTicks: 13,
      damage: 12,
      baseKB: 280,
      kbScaling: 4.2,
      hitstopTicks: 3,
      hitboxOffset: { x: 24, y: -38 },
      hitboxSize: { width: 56, height: 46 },
      blinkDistance: 165,
    },
  },
  necromante: {
    groundSpeed: 348,
    airSpeed: 320,
    attackMods: {
      damageMultiplier: 0.94,
      kbMultiplier: 0.96,
      rangeBonus: 5,
    },
    special: {
      cooldownTicks: 74,
      startupTicks: 10,
      activeTicks: 4,
      recoveryTicks: 12,
      damage: 10,
      baseKB: 250,
      kbScaling: 3.4,
      hitstopTicks: 3,
      projectile: {
        speed: 390,
        turnRate: 2.3,
        lifeTicks: 108,
        width: 22,
        height: 22,
      },
    },
  },
  valkyrie: {
    groundSpeed: 380,
    airSpeed: 360,
    attackMods: {
      damageMultiplier: 1.0,
      kbMultiplier: 1.0,
      rangeBonus: 6,
    },
    special: {
      cooldownTicks: 64,
      startupTicks: 9,
      activeTicks: 4,
      recoveryTicks: 12,
      damage: 12,
      baseKB: 280,
      kbScaling: 4.0,
      hitstopTicks: 3,
      projectile: {
        speed: 810,
        lifeTicks: 68,
        width: 34,
        height: 12,
      },
    },
  },
};
