import { COMBAT_BALANCE } from '../../data/balance';
import type { World } from '../core/World';
import { createEmptyInputFrame } from '../input/InputManager';
import type { PlayerInputFrame, PlayerRuntime } from '../types';
import { getArenaById } from '../../data/arenas';
import { resolvePlatformCollisions } from './PlatformSystem';
import { applyDirectionalInfluence } from './KnockbackSystem';

export const DROP_THROUGH_GUARD_TICKS = COMBAT_BALANCE.platformDropThrough.guardTicks;
export const DROP_THROUGH_NUDGE_PX = COMBAT_BALANCE.platformDropThrough.nudgePx;
export const DROP_THROUGH_INITIAL_VY = COMBAT_BALANCE.platformDropThrough.initialVy;
const HITSTUN_AIR_DRAG = 1.85;
const PLAYER_PUSH_FORCE = 260;
const EMPTY_INPUT = createEmptyInputFrame();

function moveToward(current: number, target: number, maxDelta: number): number {
  if (Math.abs(target - current) <= maxDelta) {
    return target;
  }
  return current + Math.sign(target - current) * maxDelta;
}

export function stepPhysicsSystem(
  world: World,
  inputs: readonly PlayerInputFrame[],
  fixedDt: number
): void {
  const arena = world.arena.id ? world.arena : getArenaById('bastilha_flutuante');

  for (let i = 0; i < world.players.length; i++) {
    const player = world.players[i]!;
    const input = inputs[i] ?? EMPTY_INPUT;

    player.physics.previousPosition.x = player.physics.position.x;
    player.physics.previousPosition.y = player.physics.position.y;

    if (player.currentAction === 'ko') {
      continue;
    }

    if (player.physics.dropThroughTicks > 0) {
      player.physics.dropThroughTicks -= 1;
      if (player.physics.dropThroughTicks === 0) {
        player.physics.dropThroughPlatformId = null;
      }
    }

    if (player.combat.landSquashTicks > 0) {
      player.combat.landSquashTicks -= 1;
    }

    // Dismiss respawn platform immediately once player acts or after timer expires
    if (player.combat.respawnPlatformTicks > 0) {
      player.combat.respawnPlatformTicks -= 1;
      const wantsToLeaveRespawn =
        input.left ||
        input.right ||
        input.downPressed ||
        input.jumpPressed ||
        input.quickAttackPressed ||
        input.heavyAttackPressed ||
        input.specialPressed ||
        input.dodgePressed;
      if (wantsToLeaveRespawn) {
        player.combat.respawnPlatformTicks = 0;
      }
    }

    stepSinglePlayerPhysics(world, player, input, fixedDt);

    const collision = resolvePlatformCollisions(player, arena.platforms);
    if (collision.landed) {
      player.combat.landSquashTicks = 6;
      if (player.combat.activeAttack) {
        const moveDef = player.profile.attacks[player.combat.activeAttack.attackId];
        if (moveDef.aerial) {
          player.combat.activeAttack = null;
        }
      }
      world.emitEvent({
        type: 'land',
        tick: world.tick,
        playerId: player.id,
        impactSpeed: collision.impactSpeed,
        position: { x: player.physics.position.x, y: player.physics.position.y },
      });
    }
  }

  for (let i = 0; i < world.players.length; i++) {
    for (let j = i + 1; j < world.players.length; j++) {
      resolveSoftPlayerSeparation(world.players[i]!, world.players[j]!, fixedDt);
    }
  }
}

function stepSinglePlayerPhysics(
  world: World,
  player: PlayerRuntime,
  input: PlayerInputFrame,
  fixedDt: number
): void {
  const phys = player.physics;
  const combat = player.combat;
  const profile = player.profile;

  const moveAxis = (input.right ? 1 : 0) - (input.left ? 1 : 0);

  // Responsive semisolid platform drop-through: ArrowDown / S drops cleanly through one-way platforms,
  // never bypassing solid ground and never conflicting with directional attacks or down-aimed specials.
  const pressingCombatAction =
    input.quickAttackPressed || input.heavyAttackPressed || input.specialPressed;
  const canDropThrough =
    phys.grounded &&
    !pressingCombatAction &&
    combat.hitstunTicks === 0 &&
    combat.activeAttack === null &&
    combat.activeSpecial === null &&
    combat.dodgeTicksRemaining === 0;

  if (canDropThrough) {
    const halfFootW = profile.hurtbox.width * 0.42;
    const standingPlat =
      world.arena.platforms.find((p) => p.id === phys.groundedPlatformId) ??
      world.arena.platforms.find(
        (p) =>
          phys.position.x + halfFootW > p.x &&
          phys.position.x - halfFootW < p.x + p.width &&
          Math.abs(phys.position.y - p.y) <= 6
      ) ??
      null;
    const isRespawnPlat = phys.groundedPlatformId === `respawn_p${player.id}`;
    const onSemisolid =
      (standingPlat !== null && standingPlat.kind === 'semisolid') || isRespawnPlat;

    if (input.downPressed) {
      player.buffer.lastDownTapTick = world.tick;
    }

    const wantsDrop = player.buffer.dropTicks > 0 || input.downPressed || input.down;
    if (onSemisolid && wantsDrop) {
      phys.dropThroughTicks = DROP_THROUGH_GUARD_TICKS;
      phys.dropThroughPlatformId = standingPlat ? standingPlat.id : phys.groundedPlatformId;
      phys.grounded = false;
      phys.groundedPlatformId = null;
      phys.position.y += DROP_THROUGH_NUDGE_PX;
      phys.velocity.y = Math.max(phys.velocity.y, DROP_THROUGH_INITIAL_VY);
      phys.jumpsRemaining = Math.min(phys.jumpsRemaining, Math.max(0, profile.maxJumps - 1));
      player.buffer.dropTicks = 0;
      player.buffer.jumpTicks = 0;
    }
  } else if (input.downPressed) {
    player.buffer.lastDownTapTick = world.tick;
  }

  // 1. Hitstun movement + Directional Influence
  if (combat.hitstunTicks > 0) {
    const steered = applyDirectionalInfluence(phys.velocity, input, combat.diWindowTicks);
    phys.velocity.x = steered.x;
    phys.velocity.y = steered.y;

    const dragFactor = Math.max(0, 1 - HITSTUN_AIR_DRAG * fixedDt);
    phys.velocity.x *= dragFactor;
    if (phys.velocity.y < 0) {
      phys.velocity.y *= Math.max(0, 1 - HITSTUN_AIR_DRAG * 0.35 * fixedDt);
    }
  } else if (combat.dodgeTicksRemaining > 0) {
    // 2. Controlled dodge burst
    const tailRatio = Math.min(1, combat.dodgeTicksRemaining / 5);
    phys.velocity.x = combat.dodgeDirection.x * profile.dodgeSpeed * (0.45 + 0.55 * tailRatio);
    if (!phys.grounded) {
      phys.velocity.y = combat.dodgeDirection.y * profile.dodgeSpeed * 0.55;
    } else {
      phys.velocity.y = 0;
    }
  } else {
    // 3. Standard horizontal locomotion
    const busyInMove = combat.activeAttack !== null || combat.activeSpecial !== null;
    if (moveAxis !== 0 && !busyInMove) {
      phys.facing = moveAxis > 0 ? 1 : -1;
    }

    const inGroundAttack = busyInMove && phys.grounded;
    const isDashSpecial =
      combat.activeSpecial !== null &&
      (profile.special.behavior === 'dash_attack' || profile.special.behavior === 'shield_dash');
    if (phys.grounded) {
      if (isDashSpecial) {
        // Keep dash momentum from SpecialSystem
      } else if (inGroundAttack || moveAxis === 0) {
        const friction = inGroundAttack ? profile.groundFriction * 1.3 : profile.groundFriction;
        phys.velocity.x = moveToward(phys.velocity.x, 0, friction * fixedDt);
      } else {
        const targetSpeed = moveAxis * profile.groundSpeed;
        const reversing = phys.velocity.x !== 0 && Math.sign(phys.velocity.x) !== moveAxis;
        const accel = reversing
          ? profile.groundAcceleration + profile.groundFriction * 0.65
          : profile.groundAcceleration;
        phys.velocity.x = moveToward(phys.velocity.x, targetSpeed, accel * fixedDt);
      }
    } else if (!isDashSpecial) {
      if (moveAxis === 0) {
        phys.velocity.x = moveToward(phys.velocity.x, 0, profile.airFriction * fixedDt);
      } else {
        const targetAir = moveAxis * profile.airSpeed;
        const exceedsInSameDir =
          Math.sign(phys.velocity.x) === moveAxis && Math.abs(phys.velocity.x) > profile.airSpeed;
        const stepAccel = exceedsInSameDir ? profile.airFriction : profile.airAcceleration;
        phys.velocity.x = moveToward(phys.velocity.x, targetAir, stepAccel * fixedDt);
      }
    }

    // 4. Jump & multi-jump execution
    let jumpedThisTick = false;
    const canJump =
      player.buffer.jumpTicks > 0 &&
      !busyInMove &&
      phys.jumpsRemaining > 0;

    if (canJump) {
      jumpedThisTick = true;
      const isDoubleJump = !phys.grounded;
      phys.velocity.y = isDoubleJump ? profile.doubleJumpVelocity : profile.jumpVelocity;
      if (isDoubleJump && moveAxis !== 0) {
        phys.velocity.x = moveAxis * profile.airSpeed * 0.88;
      }
      phys.grounded = false;
      phys.groundedPlatformId = null;
      phys.dropThroughTicks = 0;
      phys.dropThroughPlatformId = null;
      phys.fastFalling = false;
      phys.jumpsRemaining = isDoubleJump
        ? Math.max(0, phys.jumpsRemaining - 1)
        : Math.max(0, profile.maxJumps - 1);
      player.buffer.jumpTicks = 0;

      world.emitEvent({
        type: 'jump',
        tick: world.tick,
        playerId: player.id,
        isDoubleJump,
        position: { x: phys.position.x, y: phys.position.y },
      });
    }

    // 5. Vertical gravity & fast-fall (skipped on exact impulse tick for crisp frame-1 jump velocity)
    if (!phys.grounded && !jumpedThisTick) {
      if (phys.velocity.y > 0 && phys.dropThroughTicks === 0 && (input.downPressed || input.down)) {
        phys.fastFalling = true;
      }
      const terminalFall = phys.fastFalling ? profile.fastFallSpeed : profile.maxFallSpeed;
      const nextVy = phys.velocity.y + profile.gravity * fixedDt;
      phys.velocity.y =
        phys.velocity.y > terminalFall ? phys.velocity.y : Math.min(terminalFall, nextVy);
    }
  }

  // Gravity during hitstun when airborne
  if (!phys.grounded && combat.hitstunTicks > 0 && combat.dodgeTicksRemaining === 0) {
    const nextVy = phys.velocity.y + profile.gravity * fixedDt;
    phys.velocity.y =
      phys.velocity.y > profile.maxFallSpeed
        ? phys.velocity.y
        : Math.min(profile.maxFallSpeed, nextVy);
  }

  // 6. Integrate world coordinates
  phys.position.x += phys.velocity.x * fixedDt;
  phys.position.y += phys.velocity.y * fixedDt;
}

function resolveSoftPlayerSeparation(
  p1: PlayerRuntime,
  p2: PlayerRuntime,
  fixedDt: number
): void {
  if (
    p1.currentAction === 'ko' ||
    p2.currentAction === 'ko' ||
    p1.combat.dodgeTicksRemaining > 0 ||
    p2.combat.dodgeTicksRemaining > 0
  ) {
    return;
  }

  const minDistance = (p1.profile.hurtbox.width + p2.profile.hurtbox.width) * 0.38;
  const dy = Math.abs(p1.physics.position.y - p2.physics.position.y);
  const verticalThreshold = Math.min(p1.profile.hurtbox.height, p2.profile.hurtbox.height) * 0.75;
  if (dy > verticalThreshold) {
    return;
  }

  const dx = p2.physics.position.x - p1.physics.position.x;
  const absDx = Math.abs(dx);
  if (absDx >= minDistance) {
    return;
  }

  const dir = dx === 0 ? 1 : Math.sign(dx);
  const push = Math.min((minDistance - absDx) * 0.5, PLAYER_PUSH_FORCE * fixedDt);
  p1.physics.position.x -= dir * push;
  p2.physics.position.x += dir * push;
}
