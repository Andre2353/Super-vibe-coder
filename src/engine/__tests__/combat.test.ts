import { describe, expect, it } from 'vitest';
import { applyPercentageDamage } from '../combat/DamageSystem';
import { stepWorldTick } from '../core/GameState';
import { World } from '../core/World';
import { createEmptyInputFrame } from '../input/InputManager';
import {
  applyDirectionalInfluence,
  calculateHitstunTicks,
  calculateLaunchSpeed,
  calculateLaunchVector,
} from '../physics/KnockbackSystem';

describe('Combat, Non-Linear Knockback Formula, DI, Hitstop & Dodge (19.4)', () => {
  it('implements the non-linear competitive knockback curve and launch angle formulas', () => {
    const baseKB = 350;
    const targetDamage = 100;
    const kbScaling = 6.2;
    const mediumWeight = 1.0;
    const moveDamage = 16;

    // weightFactor = 200 / (100 + 100) = 1.0
    // damageFactor = 100 * (1 + 16 / 20) = 180
    // speed = 350 + 6.2 * 1.0 * 180 * 0.85
    const expectedMedium =
      baseKB + kbScaling * (200 / (mediumWeight * 100 + 100)) * (targetDamage * (1 + moveDamage / 20)) * 0.85;
    const speedMedium = calculateLaunchSpeed(baseKB, targetDamage, kbScaling, mediumWeight, moveDamage);
    expect(speedMedium).toBeCloseTo(expectedMedium, 5);

    // Lighter fighters (Assassino 0.82) fly noticeably further than heavies (Ogro 1.32)
    const speedLight = calculateLaunchSpeed(baseKB, targetDamage, kbScaling, 0.82, moveDamage);
    const speedHeavy = calculateLaunchSpeed(baseKB, targetDamage, kbScaling, 1.32, moveDamage);
    expect(speedLight).toBeGreaterThan(speedMedium);
    expect(speedMedium).toBeGreaterThan(speedHeavy);

    // Heavier incoming move damage scales knockback non-linearly higher than light jabs
    const speedJab = calculateLaunchSpeed(baseKB, targetDamage, kbScaling, mediumWeight, 5);
    expect(speedMedium).toBeGreaterThan(speedJab);

    const vecRight = calculateLaunchVector(100, 45, 1);
    const vecLeft = calculateLaunchVector(100, 45, -1);
    expect(vecRight.x).toBeCloseTo(100 * Math.cos(Math.PI / 4), 5);
    expect(vecRight.y).toBeCloseTo(-100 * Math.sin(Math.PI / 4), 5);
    expect(vecLeft.x).toBeCloseTo(-vecRight.x, 5);
    expect(vecLeft.y).toBeCloseTo(vecRight.y, 5);
  });

  it('clamps percentage damage strictly between 0% and 999%', () => {
    expect(applyPercentageDamage(0, 14)).toBe(14);
    expect(applyPercentageDamage(992, 25)).toBe(999);
    expect(applyPercentageDamage(-20, -5)).toBe(0);
    expect(applyPercentageDamage(Number.NaN, 12)).toBe(12);
  });

  it('executes ground light, ground heavy, air light, and air heavy attacks with hitstop & hitstun', () => {
    const world = new World({ arenaId: 'ponte_do_abismo', p1CharacterId: 'barbaro', p2CharacterId: 'elfo' });
    const [p1, p2] = world.players;

    // Ground heavy Smash test
    p1.physics.position.x = 760;
    p1.physics.previousPosition.x = 760;
    p2.physics.position.x = 810;
    p2.physics.previousPosition.x = 810;
    p2.combat.damage = 60;

    const smash = createEmptyInputFrame();
    smash.heavyAttackPressed = true;
    stepWorldTick(world, [smash, createEmptyInputFrame()]);
    expect(p1.combat.activeAttack?.attackId).toBe('ground_heavy');

    let hitstopObserved = 0;
    for (let i = 0; i < 16; i++) {
      stepWorldTick(world, [createEmptyInputFrame(), createEmptyInputFrame()]);
      if (world.hitstopTicksRemaining > 0) {
        hitstopObserved = Math.max(hitstopObserved, world.hitstopTicksRemaining);
        // During hitstop, target position does not move yet
        const frozenX = p2.physics.position.x;
        stepWorldTick(world, [createEmptyInputFrame(), createEmptyInputFrame()]);
        expect(p2.physics.position.x).toBe(frozenX);
        break;
      }
    }

    expect(hitstopObserved).toBeGreaterThanOrEqual(3);
    expect(p2.combat.damage).toBeGreaterThan(60);
    expect(p2.combat.hitstunTicks).toBeGreaterThanOrEqual(8);

    // Air light attack verification
    const airWorld = new World({ arenaId: 'ponte_do_abismo' });
    airWorld.players[0].physics.grounded = false;
    airWorld.players[0].physics.position.y = 500;
    const airQuick = createEmptyInputFrame();
    airQuick.quickAttackPressed = true;
    stepWorldTick(airWorld, [airQuick, createEmptyInputFrame()]);
    expect(airWorld.players[0].combat.activeAttack?.attackId).toBe('air_light');

    // Air heavy attack verification
    const airHeavyWorld = new World({ arenaId: 'ponte_do_abismo' });
    airHeavyWorld.players[0].physics.grounded = false;
    airHeavyWorld.players[0].physics.position.y = 500;
    const airHeavy = createEmptyInputFrame();
    airHeavy.heavyAttackPressed = true;
    stepWorldTick(airHeavyWorld, [airHeavy, createEmptyInputFrame()]);
    expect(airHeavyWorld.players[0].combat.activeAttack?.attackId).toBe('air_heavy');
  });

  it('applies bounded Directional Influence (DI) only inside the DI window without canceling launch speed', () => {
    const initial = { x: 600, y: -600 };
    const speedBefore = Math.hypot(initial.x, initial.y);

    const holdUpLeft = createEmptyInputFrame();
    holdUpLeft.left = true;
    holdUpLeft.up = true;

    const steered = applyDirectionalInfluence(initial, holdUpLeft, 8);
    expect(Math.hypot(steered.x, steered.y)).toBeCloseTo(speedBefore, 4);
    expect(steered.x).not.toBe(initial.x);

    // Outside DI window (0 ticks remaining) -> zero modification
    const outsideWindow = applyDirectionalInfluence(initial, holdUpLeft, 0);
    expect(outsideWindow).toEqual(initial);
    expect(calculateHitstunTicks(99999)).toBeLessThanOrEqual(54);
  });

  it('grants temporary dodge invulnerability and enforces dodge cooldown', () => {
    const world = new World({ arenaId: 'ponte_do_abismo', p1CharacterId: 'elfo' });
    const p1 = world.players[0];

    const dodgeInput = createEmptyInputFrame();
    dodgeInput.right = true;
    dodgeInput.dodgePressed = true;

    stepWorldTick(world, [dodgeInput, createEmptyInputFrame()]);
    expect(p1.combat.dodgeTicksRemaining).toBe(p1.profile.dodgeDurationTicks);
    expect(p1.combat.dodgeCooldownTicks).toBeGreaterThan(p1.profile.dodgeDurationTicks);

    let sawInvulnerability = p1.combat.invulnerabilityTicks > 0;
    for (let i = 0; i < p1.profile.dodgeDurationTicks + 2; i++) {
      stepWorldTick(world, [createEmptyInputFrame(), createEmptyInputFrame()]);
      if (p1.combat.invulnerabilityTicks > 0) {
        sawInvulnerability = true;
      }
    }

    expect(sawInvulnerability).toBe(true);
    expect(p1.combat.invulnerabilityTicks).toBe(0); // Never permanent!
    expect(p1.combat.dodgeCooldownTicks).toBeGreaterThan(0);

    // Immediate second dodge attempt during cooldown must be blocked
    const spamDodge = createEmptyInputFrame();
    spamDodge.dodgePressed = true;
    stepWorldTick(world, [spamDodge, createEmptyInputFrame()]);
    expect(p1.combat.dodgeTicksRemaining).toBe(0);
  });
});
