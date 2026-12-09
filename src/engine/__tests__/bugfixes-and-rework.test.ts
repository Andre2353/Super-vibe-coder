import { describe, expect, it } from 'vitest';
import { COMBAT_BALANCE, FIGHTER_BALANCE } from '../../data/balance';
import { getFighterProfile, ROSTER_LIST } from '../../data/roster';
import { stepWorldTick } from '../core/GameState';
import { World } from '../core/World';
import { computeProceduralPose } from '../effects/AnimationController';
import { createEmptyInputFrame, InputManager } from '../input/InputManager';

describe('Bugfixes, Platform Drop-Through, Ability Feel & Rebalance Patch v2.2', () => {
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

    for (let t = 0; t < 38; t++) {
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

  it('verifies centralized rebalance config and calibrated nerf bounds across all 16 fighters', () => {
    expect(COMBAT_BALANCE.basicAttacks.ground_light.damage).toBe(5);
    expect(COMBAT_BALANCE.basicAttacks.ground_heavy.damage).toBe(12);
    expect(COMBAT_BALANCE.basicAttacks.air_light.damage).toBe(5);
    expect(COMBAT_BALANCE.basicAttacks.air_heavy.damage).toBe(11);

    const elfo = getFighterProfile('elfo');
    expect(elfo.special.name).toBe('Disparo Triplo Místico');
    expect(elfo.special.projectile?.count).toBe(3);
    expect(elfo.special.damage).toBe(7);
    expect(elfo.special.cooldownTicks).toBeGreaterThanOrEqual(50);

    const ogro = getFighterProfile('ogro');
    expect(ogro.special.damage).toBe(17);
    expect(ogro.special.cooldownTicks).toBeGreaterThanOrEqual(75);
    expect(ogro.special.hitboxSize?.width).toBeLessThanOrEqual(100);

    // Every fighter in the 16-character roster has centralized balance & fair punish windows
    for (const fighter of ROSTER_LIST) {
      expect(FIGHTER_BALANCE[fighter.characterId]).toBeDefined();
      expect(fighter.special.damage).toBeGreaterThanOrEqual(7);
      expect(fighter.special.damage).toBeLessThanOrEqual(17);
      expect(fighter.special.cooldownTicks).toBeGreaterThanOrEqual(52);
      expect(fighter.special.startupTicks).toBeGreaterThanOrEqual(7);
      expect(fighter.special.recoveryTicks).toBeGreaterThanOrEqual(10);
      expect(fighter.special.hitstopTicks).toBeGreaterThanOrEqual(2);
      expect(fighter.special.hitstopTicks).toBeLessThanOrEqual(4);
    }
  });

  it('drops immediately through a semisolid platform on ArrowDown/Down without passing solid floor or conflicting with down-special', () => {
    const inputManager = new InputManager();
    inputManager.processKeyEvent('keydown', 'ArrowDown', 'ArrowDown', false);
    const arrowDownFrame = inputManager.consumePlayerFrame(2);
    expect(arrowDownFrame.down).toBe(true);
    expect(arrowDownFrame.downPressed).toBe(true);

    const world = new World({
      arenaId: 'bastilha_flutuante',
      p1CharacterId: 'elfo',
      p2CharacterId: 'barbaro',
    });
    const p1 = world.players[0];
    const p2 = world.players[1];
    const topSemisolid = world.arena.platforms.find((p) => p.id === 'bastilha_top')!;
    const leftSemisolid = world.arena.platforms.find((p) => p.id === 'bastilha_left')!;
    const solid = world.arena.platforms.find((p) => p.kind === 'solid')!;

    // 1. P2 pressing ArrowDown on top semisolid platform drops smoothly into falling state
    p2.physics.position = { x: topSemisolid.x + topSemisolid.width * 0.5, y: topSemisolid.y };
    p2.physics.previousPosition = { ...p2.physics.position };
    p2.physics.grounded = true;
    p2.physics.groundedPlatformId = topSemisolid.id;

    stepWorldTick(world, [createEmptyInputFrame(), arrowDownFrame]);
    expect(p2.physics.dropThroughTicks).toBeGreaterThan(0);
    expect(p2.physics.dropThroughPlatformId).toBe(topSemisolid.id);
    expect(p2.physics.grounded).toBe(false);
    expect(p2.currentAction).toBe('fall');

    for (let t = 0; t < 18; t++) {
      stepWorldTick(world, [createEmptyInputFrame(), createEmptyInputFrame()]);
    }
    expect(p2.physics.position.y).toBeGreaterThan(topSemisolid.y + 40);

    // 2. Pressing Down + Special on a semisolid platform aims downward instead of dropping through
    p1.physics.position = { x: leftSemisolid.x + leftSemisolid.width * 0.5, y: leftSemisolid.y };
    p1.physics.previousPosition = { ...p1.physics.position };
    p1.physics.velocity = { x: 0, y: 0 };
    p1.physics.grounded = true;
    p1.physics.groundedPlatformId = leftSemisolid.id;

    stepWorldTick(world, [
      { ...createEmptyInputFrame(), down: true, downPressed: true, specialPressed: true },
      createEmptyInputFrame(),
    ]);
    expect(p1.combat.activeSpecial).not.toBeNull();
    expect(p1.combat.activeSpecial?.aimY).toBe(1);
    expect(p1.physics.grounded).toBe(true);
    expect(p1.physics.dropThroughTicks).toBe(0);

    // 3. Standing on SOLID main floor -> ArrowDown / Down MUST NEVER drop through
    p2.physics.position = { x: solid.x + solid.width * 0.5, y: solid.y };
    p2.physics.previousPosition = { ...p2.physics.position };
    p2.physics.velocity = { x: 0, y: 0 };
    p2.physics.grounded = true;
    p2.physics.groundedPlatformId = solid.id;
    p2.physics.dropThroughTicks = 0;
    p2.physics.dropThroughPlatformId = null;

    for (let t = 0; t < 12; t++) {
      stepWorldTick(world, [
        createEmptyInputFrame(),
        { ...createEmptyInputFrame(), down: true, downPressed: t === 0 },
      ]);
    }
    expect(p2.physics.grounded).toBe(true);
    expect(p2.physics.position.y).toBe(solid.y);
  });

  it('produces distinct startup/active/recovery procedural poses for specials and clears special states cleanly on interruption', () => {
    const world = new World({
      arenaId: 'ponte_do_abismo',
      p1CharacterId: 'cavalheiro',
      p2CharacterId: 'assassino',
    });
    const p1 = world.players[0];
    const p2 = world.players[1];

    // Trigger Cavalheiro shield dash -> startup coil then active lunge
    stepWorldTick(world, [{ ...createEmptyInputFrame(), specialPressed: true }, createEmptyInputFrame()]);
    expect(p1.combat.activeSpecial).not.toBeNull();
    expect(p1.combat.reflectActiveTicks).toBeGreaterThan(0);
    const startupPose = computeProceduralPose(p1, world.tick, false);
    expect(startupPose.scaleX).toBeLessThan(1);

    for (let t = 0; t < p1.profile.special.startupTicks + 1; t++) {
      stepWorldTick(world, [createEmptyInputFrame(), createEmptyInputFrame()]);
    }
    const activePose = computeProceduralPose(p1, world.tick, false);
    expect(activePose.scaleX).toBeGreaterThan(1);

    // Simulate hitstun interruption -> activeSpecial, reflectActiveTicks, and castFlashTicks all clear cleanly
    p1.combat.hitstunTicks = 12;
    stepWorldTick(world, [createEmptyInputFrame(), createEmptyInputFrame()]);
    expect(p1.combat.activeSpecial).toBeNull();
    expect(p1.combat.reflectActiveTicks).toBe(0);
    expect(p1.combat.castFlashTicks).toBe(0);

    // Assassino blink strike resets grounded cleanly so midair blinks never lock grounded state
    p1.physics.position = { x: 820, y: 420 };
    p1.physics.grounded = false;
    p2.physics.position = { x: 960, y: 630 };
    p2.physics.grounded = true;
    stepWorldTick(world, [createEmptyInputFrame(), { ...createEmptyInputFrame(), specialPressed: true }]);
    for (let t = 0; t < p2.profile.special.startupTicks + 2; t++) {
      stepWorldTick(world, [createEmptyInputFrame(), createEmptyInputFrame()]);
    }
    expect(p2.physics.grounded).toBe(false);
  });
});
