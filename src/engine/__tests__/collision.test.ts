import { describe, expect, it } from 'vitest';
import {
  evaluatePlayerActiveHitbox,
  isAttackHitboxActive,
} from '../combat/HitboxSystem';
import { evaluatePlayerHurtbox } from '../combat/HurtboxSystem';
import { stepWorldTick } from '../core/GameState';
import { World } from '../core/World';
import { createEmptyInputFrame } from '../input/InputManager';
import {
  intersectsAABB,
  sweptAABBIntersects,
} from '../physics/CollisionSystem';

describe('AABB Collision, Hitbox/Hurtbox & Anti-Tunneling (19.3)', () => {
  it('accurately detects AABB intersection and non-intersection', () => {
    const boxA = { x: 100, y: 100, width: 50, height: 60 };
    const boxB = { x: 130, y: 120, width: 40, height: 40 };
    const boxDisjoint = { x: 150, y: 100, width: 40, height: 40 }; // touching edge only -> no overlap

    expect(intersectsAABB(boxA, boxB)).toBe(true);
    expect(intersectsAABB(boxA, boxDisjoint)).toBe(false);
  });

  it('activates hitboxes strictly during activeTicks (never during startup or recovery)', () => {
    const world = new World({ arenaId: 'ponte_do_abismo', p1CharacterId: 'elfo' });
    const p1 = world.players[0];
    const move = p1.profile.attacks.ground_light;

    expect(isAttackHitboxActive(move, 0)).toBe(false);
    expect(isAttackHitboxActive(move, move.startupTicks - 1)).toBe(false);
    expect(isAttackHitboxActive(move, move.startupTicks)).toBe(true);
    expect(isAttackHitboxActive(move, move.startupTicks + move.activeTicks - 1)).toBe(true);
    expect(isAttackHitboxActive(move, move.startupTicks + move.activeTicks)).toBe(false);

    // Trigger ground_light in World and inspect tick-by-tick
    const atkInput = createEmptyInputFrame();
    atkInput.quickAttackPressed = true;
    stepWorldTick(world, [atkInput, createEmptyInputFrame()]);
    expect(evaluatePlayerActiveHitbox(p1)).toBeNull();
  });

  it('prevents duplicate hits from the same attack instance and respects invulnerability', () => {
    const world = new World({ arenaId: 'ponte_do_abismo', p1CharacterId: 'elfo', p2CharacterId: 'barbaro' });
    const [p1, p2] = world.players;

    // Place fighters within melee range
    p1.physics.position.x = 700;
    p1.physics.previousPosition.x = 700;
    p2.physics.position.x = 742;
    p2.physics.previousPosition.x = 742;

    const atk = createEmptyInputFrame();
    atk.quickAttackPressed = true;
    stepWorldTick(world, [atk, createEmptyInputFrame()]);

    let hitCount = 0;
    for (let i = 0; i < 25; i++) {
      // Keep p2 nearby even after knockback to prove multi-active-tick dedup works
      p2.physics.position.x = 742;
      stepWorldTick(world, [createEmptyInputFrame(), createEmptyInputFrame()]);
      const events = world.drainEvents();
      hitCount += events.filter((e) => e.type === 'hit_landed').length;
    }
    expect(hitCount).toBe(1);

    // Grant invulnerability to P2 and attack again -> 0 hits
    p2.combat.invulnerabilityTicks = 60;
    expect(evaluatePlayerHurtbox(p2).invulnerable).toBe(true);

    const atk2 = createEmptyInputFrame();
    atk2.quickAttackPressed = true;
    stepWorldTick(world, [atk2, createEmptyInputFrame()]);
    for (let i = 0; i < 20; i++) {
      p2.physics.position.x = 742;
      stepWorldTick(world, [createEmptyInputFrame(), createEmptyInputFrame()]);
      const events = world.drainEvents();
      expect(events.filter((e) => e.type === 'hit_landed').length).toBe(0);
    }
  });

  it('prevents high-velocity tunneling for both swept AABB and thin platforms', () => {
    const startBox = { x: 100, y: 200, width: 24, height: 24 };
    const endBox = { x: 420, y: 200, width: 24, height: 24 };
    const thinTarget = { x: 250, y: 190, width: 16, height: 44 };

    expect(intersectsAABB(startBox, thinTarget)).toBe(false);
    expect(intersectsAABB(endBox, thinTarget)).toBe(false);
    expect(sweptAABBIntersects(startBox, endBox, thinTarget)).toBe(true);

    // High downward speed onto 18px-thick semisolid platform must still land cleanly
    const world = new World({ arenaId: 'bastilha_flutuante', p1CharacterId: 'elfo' });
    const p1 = world.players[0];
    const topPlat = world.arena.platforms.find((p) => p.id === 'bastilha_top')!;
    p1.physics.grounded = false;
    p1.physics.groundedPlatformId = null;
    p1.physics.position = { x: topPlat.x + 80, y: topPlat.y - 6 };
    p1.physics.previousPosition = { x: topPlat.x + 80, y: topPlat.y - 6 };
    p1.physics.velocity = { x: 0, y: 1800 }; // 30 wu in single tick (> 18wu platform height!)

    stepWorldTick(world, [createEmptyInputFrame(), createEmptyInputFrame()]);
    expect(p1.physics.grounded).toBe(true);
    expect(p1.physics.position.y).toBe(topPlat.y);
  });
});
