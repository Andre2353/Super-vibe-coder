import { describe, expect, it } from 'vitest';
import { getFighterProfile, ROSTER_LIST } from '../../data/roster';
import { stepWorldTick } from '../core/GameState';
import { World } from '../core/World';
import { createEmptyInputFrame } from '../input/InputManager';

describe('Bugfixes & Combat Rework — Attack Unlock, Elfo Buff, Specials & Semisolid Drop-Through', () => {
  it('always exits basic and special attack states cleanly without ever locking the fighter', () => {
    const world = new World({
      arenaId: 'ponte_do_abismo',
      p1CharacterId: 'barbaro',
      p2CharacterId: 'elfo',
    });
    const p1 = world.players[0];

    // 1. Ground heavy attack exits cleanly and allows immediate running afterward
    stepWorldTick(world, [{ ...createEmptyInputFrame(), heavyAttackPressed: true }, createEmptyInputFrame()]);
    expect(p1.combat.activeAttack).not.toBeNull();

    for (let t = 0; t < 35; t++) {
      stepWorldTick(world, [createEmptyInputFrame(), createEmptyInputFrame()]);
    }
    expect(p1.combat.activeAttack).toBeNull();
    expect(p1.currentAction).toBe('idle');

    // 2. Special move exits cleanly without locking
    stepWorldTick(world, [{ ...createEmptyInputFrame(), specialPressed: true }, createEmptyInputFrame()]);
    expect(p1.combat.activeSpecial).not.toBeNull();

    for (let t = 0; t < 40; t++) {
      stepWorldTick(world, [createEmptyInputFrame(), createEmptyInputFrame()]);
    }
    expect(p1.combat.activeSpecial).toBeNull();
    expect(p1.currentAction).not.toBe('attack');

    // Immediate movement right after special finishes
    const xBefore = p1.physics.position.x;
    for (let t = 0; t < 10; t++) {
      stepWorldTick(world, [{ ...createEmptyInputFrame(), right: true }, createEmptyInputFrame()]);
    }
    expect(p1.physics.position.x).toBeGreaterThan(xBefore + 20);
  });

  it('verifies Elfo rework/buff and impactful specials across all 16 fighters', () => {
    const elfo = getFighterProfile('elfo');
    expect(elfo.jumpVelocity).toBeLessThanOrEqual(-790);
    expect(elfo.groundSpeed).toBeGreaterThanOrEqual(430);
    expect(elfo.special.name).toBe('Disparo Triplo Místico');
    expect(elfo.special.cooldownTicks).toBeGreaterThanOrEqual(150);
    expect(elfo.special.cooldownTicks).toBeLessThanOrEqual(
      Math.min(...ROSTER_LIST.map((f) => f.special.cooldownTicks))
    );
    expect(elfo.special.damage).toBeGreaterThanOrEqual(9);
    expect(elfo.special.baseKB).toBeGreaterThanOrEqual(290);
    expect(elfo.special.projectile?.count).toBe(3);

    // Every fighter in the 16-character roster has a meaningful, impactful special
    for (const fighter of ROSTER_LIST) {
      expect(fighter.special.damage).toBeGreaterThanOrEqual(9);
      expect(fighter.special.baseKB).toBeGreaterThanOrEqual(280);
      expect(fighter.special.kbScaling).toBeGreaterThanOrEqual(3.5);
    }
  });

  it('drops immediately through a semisolid platform when pressing Down, without dropping through solid ground', () => {
    const world = new World({
      arenaId: 'bastilha_flutuante',
      p1CharacterId: 'elfo',
      p2CharacterId: 'barbaro',
    });
    const p1 = world.players[0];
    const semisolid = world.arena.platforms.find((p) => p.kind === 'semisolid')!;
    const solid = world.arena.platforms.find((p) => p.kind === 'solid')!;

    // Place P1 grounded on the semisolid platform
    p1.physics.position = { x: semisolid.x + semisolid.width * 0.5, y: semisolid.y };
    p1.physics.previousPosition = { ...p1.physics.position };
    p1.physics.grounded = true;
    p1.physics.groundedPlatformId = semisolid.id;

    // Single Down press triggers immediate drop-through
    stepWorldTick(world, [{ ...createEmptyInputFrame(), down: true, downPressed: true }, createEmptyInputFrame()]);
    expect(p1.physics.dropThroughTicks).toBeGreaterThan(0);
    expect(p1.physics.grounded).toBe(false);

    for (let t = 0; t < 15; t++) {
      stepWorldTick(world, [createEmptyInputFrame(), createEmptyInputFrame()]);
    }
    expect(p1.physics.position.y).toBeGreaterThan(semisolid.y + 30);

    // Place P1 grounded on the main SOLID floor -> pressing Down MUST NOT drop through
    p1.physics.position = { x: solid.x + solid.width * 0.5, y: solid.y };
    p1.physics.previousPosition = { ...p1.physics.position };
    p1.physics.velocity = { x: 0, y: 0 };
    p1.physics.grounded = true;
    p1.physics.groundedPlatformId = solid.id;
    p1.physics.dropThroughTicks = 0;

    for (let t = 0; t < 10; t++) {
      stepWorldTick(world, [{ ...createEmptyInputFrame(), down: true, downPressed: t === 0 }, createEmptyInputFrame()]);
    }
    expect(p1.physics.grounded).toBe(true);
    expect(p1.physics.position.y).toBe(solid.y);
  });
});
