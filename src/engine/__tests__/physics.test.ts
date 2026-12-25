import { describe, expect, it } from 'vitest';
import { stepWorldTick } from '../core/GameState';
import { World } from '../core/World';
import { createEmptyInputFrame } from '../input/InputManager';

describe('Physics & Semisolid Platform System (19.2)', () => {
  it('accelerates horizontally and caps velocity at groundSpeed', () => {
    const world = new World({ arenaId: 'ponte_do_abismo', p1CharacterId: 'elfo' });
    const p1 = world.players[0];
    const startX = p1.physics.position.x;

    for (let i = 0; i < 60; i++) {
      const moveRight = createEmptyInputFrame();
      moveRight.right = true;
      stepWorldTick(world, [moveRight, createEmptyInputFrame()]);
    }

    expect(p1.physics.position.x).toBeGreaterThan(startX + 180);
    expect(p1.physics.velocity.x).toBeLessThanOrEqual(p1.profile.groundSpeed + 1e-5);
  });

  it('applies gravity, caps fall speed at maxFallSpeed, and resets jumps on landing', () => {
    const world = new World({ arenaId: 'ponte_do_abismo', p1CharacterId: 'elfo' });
    const p1 = world.players[0];
    p1.physics.position = { x: 600, y: 80 };
    p1.physics.previousPosition = { x: 600, y: 80 };
    p1.physics.grounded = false;
    p1.physics.groundedPlatformId = null;
    p1.physics.jumpsRemaining = 0;

    let maxObservedVy = 0;
    for (let i = 0; i < 90; i++) {
      stepWorldTick(world, [createEmptyInputFrame(), createEmptyInputFrame()]);
      maxObservedVy = Math.max(maxObservedVy, p1.physics.velocity.y);
      if (p1.physics.grounded) {
        break;
      }
    }

    expect(maxObservedVy).toBeLessThanOrEqual(p1.profile.maxFallSpeed + 1e-5);
    expect(p1.physics.grounded).toBe(true);
    expect(p1.physics.jumpsRemaining).toBe(p1.profile.maxJumps);
  });

  it('supports double jump for standard fighters and triple jump for Valkyrie', () => {
    const world = new World({
      arenaId: 'ponte_do_abismo',
      p1CharacterId: 'elfo',
      p2CharacterId: 'valkyrie',
    });
    const elfo = world.players[0];
    const valkyrie = world.players[1];

    expect(elfo.profile.maxJumps).toBe(2);
    expect(valkyrie.profile.maxJumps).toBe(3);

    const pressJump = () => {
      const f = createEmptyInputFrame();
      f.up = true;
      f.jumpPressed = true;
      return f;
    };

    // Jump 1 (Ground)
    stepWorldTick(world, [pressJump(), pressJump()]);
    expect(elfo.physics.jumpsRemaining).toBe(1);
    expect(valkyrie.physics.jumpsRemaining).toBe(2);

    // Advance 8 ticks in midair
    for (let i = 0; i < 8; i++) {
      stepWorldTick(world, [createEmptyInputFrame(), createEmptyInputFrame()]);
    }

    // Jump 2 (Air)
    stepWorldTick(world, [pressJump(), pressJump()]);
    expect(elfo.physics.jumpsRemaining).toBe(0);
    expect(valkyrie.physics.jumpsRemaining).toBe(1);

    for (let i = 0; i < 8; i++) {
      stepWorldTick(world, [createEmptyInputFrame(), createEmptyInputFrame()]);
    }

    // Jump 3 (Air): Elfo cannot jump again, Valkyrie executes 3rd jump!
    const elfoVyBefore = elfo.physics.velocity.y;
    stepWorldTick(world, [pressJump(), pressJump()]);
    expect(elfo.physics.velocity.y).toBeGreaterThan(elfoVyBefore); // Gravity kept pulling Elfo down
    expect(valkyrie.physics.velocity.y).toBeCloseTo(valkyrie.profile.doubleJumpVelocity, 1);
    expect(valkyrie.physics.jumpsRemaining).toBe(0);
  });

  it('passes upward through semisolid platforms, lands from above, and drops through on Down+Jump', () => {
    const world = new World({ arenaId: 'bastilha_flutuante', p1CharacterId: 'elfo' });
    const p1 = world.players[0];
    const leftSemisolid = world.arena.platforms.find((p) => p.id === 'bastilha_left')!;
    expect(leftSemisolid.kind).toBe('semisolid');

    // Position P1 directly underneath left_rampart (y=620, rampart at y=475)
    p1.physics.position.x = leftSemisolid.x + leftSemisolid.width * 0.5;
    p1.physics.previousPosition.x = p1.physics.position.x;

    // Jump from main keep upward through semisolid platform
    const jump = createEmptyInputFrame();
    jump.up = true;
    jump.jumpPressed = true;
    stepWorldTick(world, [jump, createEmptyInputFrame()]);

    let passedAboveSemisolid = false;
    for (let i = 0; i < 65; i++) {
      stepWorldTick(world, [createEmptyInputFrame(), createEmptyInputFrame()]);
      if (p1.physics.position.y < leftSemisolid.y - 5) {
        passedAboveSemisolid = true;
      }
      if (passedAboveSemisolid && p1.physics.grounded) {
        break;
      }
    }

    expect(passedAboveSemisolid).toBe(true);
    expect(p1.physics.grounded).toBe(true);
    expect(p1.physics.groundedPlatformId).toBe('bastilha_left');
    expect(p1.physics.position.y).toBe(leftSemisolid.y);

    // Intentional drop-through via Down + Jump
    const dropInput = createEmptyInputFrame();
    dropInput.down = true;
    dropInput.downPressed = true;
    dropInput.up = true;
    dropInput.jumpPressed = true;
    stepWorldTick(world, [dropInput, createEmptyInputFrame()]);

    expect(p1.physics.grounded).toBe(false);
    expect(p1.physics.dropThroughTicks).toBeGreaterThan(0);

    for (let i = 0; i < 40; i++) {
      stepWorldTick(world, [createEmptyInputFrame(), createEmptyInputFrame()]);
      if (p1.physics.grounded) break;
    }
    expect(p1.physics.groundedPlatformId).toBe('bastilha_main');
  });
});
