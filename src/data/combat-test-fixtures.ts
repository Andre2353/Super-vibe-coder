import manifestJson from './sprites-manifest.json';
import { buildPrototypeAttackSet } from '../engine/combat/AttackDefinitions';
import type { FighterCombatProfile } from '../engine/types';
import type { SpritesManifest } from '../types/manifest';

const manifest = manifestJson as SpritesManifest;

/**
 * PHASE 2 TEMPORARY COMBAT TEST FIXTURES.
 *
 * IMPORTANT: This module is NOT the definitive 16-fighter roster (reserved for Phase 3).
 * It supplies explicit, typed test profiles mapped onto verified sprite IDs from
 * `sprites-manifest.json` so Phase 2 physics, multi-jump, weight scaling, and local 1v1
 * combat can be thoroughly validated without fabricating assets.
 */
export const COMBAT_TEST_FIXTURES: Readonly<Record<string, FighterCombatProfile>> = {
  elfo: {
    characterId: 'elfo',
    displayName: 'Elfo (Fixture Ágil)',
    isTemporaryFixture: true,
    weight: 0.88,
    groundSpeed: 410,
    groundAcceleration: 2800,
    groundFriction: 2400,
    airSpeed: 345,
    airAcceleration: 1850,
    airFriction: 320,
    gravity: 1660,
    maxFallSpeed: 760,
    fastFallSpeed: 980,
    jumpVelocity: -760,
    doubleJumpVelocity: -690,
    maxJumps: 2,
    dodgeSpeed: 540,
    dodgeDurationTicks: 16,
    dodgeInvulnStartTick: 2,
    dodgeInvulnEndTick: 12,
    dodgeCooldownTicks: 38,
    hurtbox: { width: 44, height: 74, offsetX: 0, offsetY: 0 },
    spriteScale: 1.55,
    accentColor: '#44d6e8',
    attacks: buildPrototypeAttackSet({
      damageMultiplier: 0.95,
      kbMultiplier: 0.96,
      rangeBonus: 6,
      startupDeltaTicks: -1,
      recoveryDeltaTicks: -1,
    }),
  },
  barbaro: {
    characterId: 'barbaro',
    displayName: 'Bárbaro (Fixture Pesado)',
    isTemporaryFixture: true,
    weight: 1.16,
    groundSpeed: 345,
    groundAcceleration: 2350,
    groundFriction: 2200,
    airSpeed: 295,
    airAcceleration: 1550,
    airFriction: 300,
    gravity: 1740,
    maxFallSpeed: 810,
    fastFallSpeed: 1040,
    jumpVelocity: -755,
    doubleJumpVelocity: -680,
    maxJumps: 2,
    dodgeSpeed: 480,
    dodgeDurationTicks: 17,
    dodgeInvulnStartTick: 2,
    dodgeInvulnEndTick: 11,
    dodgeCooldownTicks: 42,
    hurtbox: { width: 52, height: 78, offsetX: 0, offsetY: 0 },
    spriteScale: 1.6,
    accentColor: '#de4538',
    attacks: buildPrototypeAttackSet({
      damageMultiplier: 1.12,
      kbMultiplier: 1.08,
      rangeBonus: 8,
      startupDeltaTicks: 1,
      recoveryDeltaTicks: 2,
    }),
  },
  demonio: {
    characterId: 'demonio',
    displayName: 'Demônio (Fixture 3 Pulos)',
    isTemporaryFixture: true,
    weight: 0.96,
    groundSpeed: 380,
    groundAcceleration: 2550,
    groundFriction: 2250,
    airSpeed: 360,
    airAcceleration: 1950,
    airFriction: 280,
    gravity: 1580,
    maxFallSpeed: 730,
    fastFallSpeed: 950,
    jumpVelocity: -735,
    doubleJumpVelocity: -665,
    maxJumps: 3,
    dodgeSpeed: 520,
    dodgeDurationTicks: 16,
    dodgeInvulnStartTick: 2,
    dodgeInvulnEndTick: 12,
    dodgeCooldownTicks: 40,
    hurtbox: { width: 50, height: 78, offsetX: 0, offsetY: 0 },
    spriteScale: 1.6,
    accentColor: '#ff7a45',
    attacks: buildPrototypeAttackSet({
      damageMultiplier: 1.04,
      kbMultiplier: 1.02,
      rangeBonus: 10,
    }),
  },
  ogro: {
    characterId: 'ogro',
    displayName: 'Ogro (Fixture Colosso)',
    isTemporaryFixture: true,
    weight: 1.32,
    groundSpeed: 305,
    groundAcceleration: 2050,
    groundFriction: 2150,
    airSpeed: 265,
    airAcceleration: 1400,
    airFriction: 320,
    gravity: 1820,
    maxFallSpeed: 850,
    fastFallSpeed: 1080,
    jumpVelocity: -750,
    doubleJumpVelocity: -670,
    maxJumps: 2,
    dodgeSpeed: 440,
    dodgeDurationTicks: 18,
    dodgeInvulnStartTick: 3,
    dodgeInvulnEndTick: 11,
    dodgeCooldownTicks: 46,
    hurtbox: { width: 58, height: 82, offsetX: 0, offsetY: 0 },
    spriteScale: 1.68,
    accentColor: '#e8c776',
    attacks: buildPrototypeAttackSet({
      damageMultiplier: 1.22,
      kbMultiplier: 1.15,
      rangeBonus: 12,
      startupDeltaTicks: 2,
      recoveryDeltaTicks: 3,
    }),
  },
};

export const DEFAULT_P1_TEST_ID = 'elfo';
export const DEFAULT_P2_TEST_ID = 'barbaro';

export const SELECTABLE_TEST_FIGHTER_IDS = ['elfo', 'barbaro', 'demonio', 'ogro'] as const;

export function getTestCombatProfile(characterId: string): FighterCombatProfile {
  const direct = COMBAT_TEST_FIXTURES[characterId];
  if (direct) {
    return direct;
  }

  const manifestEntry = manifest.fighters.find((f) => f.id === characterId);
  const fallbackName = manifestEntry ? `${manifestEntry.name} (Fixture Base)` : 'Elfo (Fixture Ágil)';
  const validId = manifestEntry ? manifestEntry.id : DEFAULT_P1_TEST_ID;

  return {
    ...COMBAT_TEST_FIXTURES[DEFAULT_P1_TEST_ID]!,
    characterId: validId,
    displayName: fallbackName,
  };
}
