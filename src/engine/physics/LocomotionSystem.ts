import { resolveArenaLedges } from '../../data/arenas/ArenaSchema';
import {
  getEffectiveAirSpeed,
  getEffectiveGroundSpeed,
} from '../combat/PassiveSystem';
import {
  KNOCKBACK_CONFIG,
  SAMURAI_BALANCE_CONFIG,
} from '../config/CombatConfig';
import {
  COLLISION_CONFIG,
  LEDGE_CONFIG,
  LOCOMOTION_CONFIG,
} from '../config/PhysicsConfig';
import type { World } from '../core/World';
import type {
  FacingDirection,
  PlayerInputFrame,
  PlayerRuntime,
} from '../types';
import { applyDirectionalInfluence } from './KnockbackSystem';
import { probeAdjacentJumpableWall } from './SweptCollisionSolver';

function moveToward(current: number, target: number, maxDelta: number): number {
  if (Math.abs(target - current) <= maxDelta) {
    return target;
  }
  return current + Math.sign(target - current) * maxDelta;
}

/**
 * Advances a single fighter's 60 Hz deterministic locomotion:
 * - Ledge Hang actions (Jump, Climb, Drop)
 * - Semisolid active drop-through
 * - Hitstun + DI + air drag
 * - 8-way Air-Dodge & Ground Dodge burst
 * - Dash-Dance instant pivot + Samurai coupled attack micro-momentum
 * - Wall-Jump, Coyote Ground Jump, Multi-Jump, Gravity & Fast-Fall
 */
export function stepFighterLocomotion(
  world: World,
  player: PlayerRuntime,
  input: PlayerInputFrame,
  fixedDt: number
): void {
  const phys = player.physics;
  const combat = player.combat;
  const profile = player.profile;

  if (phys.coyoteTicks > 0 && !phys.grounded) {
    phys.coyoteTicks -= 1;
  }
  if (phys.initialDashTicks > 0) {
    phys.initialDashTicks -= 1;
  }
  if (phys.dashPivotTicks > 0) {
    phys.dashPivotTicks -= 1;
  }
  if (phys.wallJumpLockoutTicks > 0) {
    phys.wallJumpLockoutTicks -= 1;
  }
  if (phys.ledgeReleaseCooldownTicks > 0) {
    phys.ledgeReleaseCooldownTicks -= 1;
  }
  if (phys.ledgeTrumpStunTicks > 0) {
    phys.ledgeTrumpStunTicks -= 1;
  }

  const moveAxis = ((input.right ? 1 : 0) - (input.left ? 1 : 0)) as -1 | 0 | 1;

  // 0. Ledge Hang State Machine (Jump / Climb / Release)
  if (phys.grabbedLedgeId !== null) {
    if (combat.hitstunTicks > 0) {
      phys.grabbedLedgeId = null;
      phys.ledgeReleaseCooldownTicks = LEDGE_CONFIG.RELEASE_COOLDOWN_TICKS;
    } else {
      handleLedgeHangActions(world, player, input, moveAxis);
      if (phys.grabbedLedgeId !== null) {
        return;
      }
    }
  }

  // 1. Responsive Semisolid Drop-Through
  const canDropThrough =
    phys.grounded &&
    combat.hitstunTicks === 0 &&
    combat.activeAttack === null &&
    combat.activeSpecial === null &&
    combat.dodgeTicksRemaining === 0;

  if (canDropThrough) {
    const standingPlat =
      world.arena.platforms.find((p) => p.id === phys.groundedPlatformId) ?? null;
    const onSemisolid =
      (standingPlat !== null && standingPlat.kind === 'semisolid') ||
      phys.groundedPlatformId === `respawn_p${player.id}`;

    if (input.downPressed) {
      player.buffer.lastDownTapTick = world.tick;
    }

    if (onSemisolid && (input.downPressed || input.down)) {
      phys.dropThroughTicks = COLLISION_CONFIG.DROP_THROUGH_IGNORE_TICKS;
      phys.grounded = false;
      phys.groundedPlatformId = null;
      phys.coyoteTicks = 0;
      phys.jumpsRemaining = Math.min(phys.jumpsRemaining, Math.max(0, profile.maxJumps - 1));
      phys.velocity.y = Math.max(phys.velocity.y, COLLISION_CONFIG.DROP_THROUGH_INITIAL_VY);
      player.buffer.jumpTicks = 0;
    }
  } else if (input.downPressed) {
    player.buffer.lastDownTapTick = world.tick;
  }

  // 2. Hitstun + Directional Influence
  if (combat.hitstunTicks > 0) {
    const steered = applyDirectionalInfluence(phys.velocity, input, combat.diWindowTicks);
    phys.velocity.x = steered.x;
    phys.velocity.y = steered.y;

    const dragFactor = Math.max(0, 1 - KNOCKBACK_CONFIG.HITSTUN_AIR_DRAG * fixedDt);
    phys.velocity.x *= dragFactor;
    if (phys.velocity.y < 0) {
      phys.velocity.y *= Math.max(
        0,
        1 -
          KNOCKBACK_CONFIG.HITSTUN_AIR_DRAG *
            KNOCKBACK_CONFIG.HITSTUN_UPWARD_DRAG_SCALE *
            fixedDt
      );
    }
  } else if (combat.dodgeTicksRemaining > 0) {
    // 3. Directional Air-Dodge & Ground Dodge Burst
    const tailRatio = Math.min(
      1,
      combat.dodgeTicksRemaining / LOCOMOTION_CONFIG.DODGE_TAIL_TICKS
    );
    const speedEnvelope =
      profile.dodgeSpeed *
      (LOCOMOTION_CONFIG.DODGE_BASE_SPEED_RATIO +
        LOCOMOTION_CONFIG.DODGE_TAIL_SPEED_RATIO * tailRatio);
    phys.velocity.x = combat.dodgeDirection.x * speedEnvelope;
    if (!phys.grounded) {
      phys.velocity.y =
        combat.dodgeDirection.y *
        profile.dodgeSpeed *
        LOCOMOTION_CONFIG.AIR_DODGE_VERTICAL_RATIO;
    } else {
      phys.velocity.y = 0;
    }
  } else {
    // 4. Dash-Dance, Samurai Attack Micro-Momentum & Standard Horizontal Locomotion
    applyAttackMicroMomentumIfNeeded(player);

    const busyInMove = combat.activeAttack !== null || combat.activeSpecial !== null;
    if (moveAxis !== 0 && !busyInMove && phys.wallJumpLockoutTicks === 0) {
      phys.facing = moveAxis > 0 ? 1 : -1;
    }

    const inGroundAttack = busyInMove && phys.grounded;
    const isDashSpecial =
      combat.activeSpecial !== null &&
      (profile.special.behavior === 'dash_attack' ||
        profile.special.behavior === 'shield_dash');

    const effectiveGroundSpeed = getEffectiveGroundSpeed(player);
    const effectiveAirSpeed = getEffectiveAirSpeed(player);
    const elfoAirAccelBoost = player.characterId === 'elfo' ? 1.1 : 1;

    if (phys.grounded) {
      if (!isDashSpecial) {
        if (inGroundAttack || moveAxis === 0) {
          const isSamurai = player.characterId === SAMURAI_BALANCE_CONFIG.CHARACTER_ID;
          const attackFrictionScale = isSamurai
            ? LOCOMOTION_CONFIG.SAMURAI_ATTACK_FRICTION_MULTIPLIER
            : LOCOMOTION_CONFIG.ATTACK_GROUND_FRICTION_MULTIPLIER;
          const friction = inGroundAttack
            ? profile.groundFriction * attackFrictionScale
            : profile.groundFriction;
          phys.velocity.x = moveToward(phys.velocity.x, 0, friction * fixedDt);
        } else {
          const reversing =
            phys.velocity.x !== 0 && Math.sign(phys.velocity.x) !== moveAxis;

          if (reversing && phys.initialDashTicks > 0) {
            // Responsive Dash-Dance Pivot: instant reversal preserving dash momentum
            phys.initialDashTicks = LOCOMOTION_CONFIG.INITIAL_DASH_TICKS;
            phys.dashPivotTicks = 5;
            const pivotSpeed = Math.min(
              effectiveGroundSpeed * LOCOMOTION_CONFIG.DASH_PIVOT_BOOST_FACTOR,
              Math.max(effectiveGroundSpeed * 0.72, Math.abs(phys.velocity.x))
            );
            phys.velocity.x = moveAxis * pivotSpeed;
          } else {
            if (Math.abs(phys.velocity.x) < 36 && phys.initialDashTicks === 0) {
              phys.initialDashTicks = LOCOMOTION_CONFIG.INITIAL_DASH_TICKS;
            }
            const targetSpeed = moveAxis * effectiveGroundSpeed;
            const accel = reversing
              ? profile.groundAcceleration +
                profile.groundFriction * LOCOMOTION_CONFIG.REVERSE_TRACTION_FACTOR
              : profile.groundAcceleration;
            phys.velocity.x = moveToward(phys.velocity.x, targetSpeed, accel * fixedDt);
          }
        }
      }
    } else if (!isDashSpecial && phys.wallJumpLockoutTicks === 0) {
      if (moveAxis === 0) {
        phys.velocity.x = moveToward(phys.velocity.x, 0, profile.airFriction * fixedDt);
      } else {
        const targetAir = moveAxis * effectiveAirSpeed;
        const exceedsInSameDir =
          Math.sign(phys.velocity.x) === moveAxis &&
          Math.abs(phys.velocity.x) > effectiveAirSpeed;
        const stepAccel = exceedsInSameDir
          ? profile.airFriction
          : profile.airAcceleration * elfoAirAccelBoost;
        phys.velocity.x = moveToward(phys.velocity.x, targetAir, stepAccel * fixedDt);
      }
    }

    // 5. Wall-Jump, Coyote Ground Jump & Aerial Multi-Jump
    let jumpedThisTick = false;

    if (!phys.grounded && !busyInMove && player.buffer.jumpTicks > 0) {
      const halfFootWidth = profile.hurtbox.width * COLLISION_CONFIG.FOOT_HALF_WIDTH_RATIO;
      const wallNormal =
        phys.wallSliding && phys.wallNormalX !== 0
          ? phys.wallNormalX
          : probeAdjacentJumpableWall(
              phys.position,
              halfFootWidth,
              profile.hurtbox.height,
              world.arena.platforms
            );

      if (wallNormal !== 0 && phys.coyoteTicks === 0) {
        jumpedThisTick = true;
        phys.velocity.x = wallNormal * COLLISION_CONFIG.WALL_JUMP_HORIZONTAL_SPEED;
        phys.velocity.y = COLLISION_CONFIG.WALL_JUMP_VERTICAL_SPEED;
        phys.facing = wallNormal as FacingDirection;
        phys.wallSliding = false;
        phys.wallNormalX = 0;
        phys.wallJumpLockoutTicks = COLLISION_CONFIG.WALL_JUMP_LOCKOUT_TICKS;
        phys.fastFalling = false;
        player.buffer.jumpTicks = 0;

        world.emitEvent({
          type: 'wall_jump',
          tick: world.tick,
          playerId: player.id,
          wallNormalX: wallNormal,
          position: { x: phys.position.x, y: phys.position.y },
        });
      }
    }

    const hasCoyoteOrGround = phys.grounded || phys.coyoteTicks > 0;
    const canStandardJump =
      !jumpedThisTick &&
      player.buffer.jumpTicks > 0 &&
      !busyInMove &&
      (hasCoyoteOrGround || phys.jumpsRemaining > 0);

    if (canStandardJump) {
      jumpedThisTick = true;
      const isDoubleJump = !hasCoyoteOrGround;
      phys.velocity.y = isDoubleJump ? profile.doubleJumpVelocity : profile.jumpVelocity;
      if (isDoubleJump && moveAxis !== 0) {
        phys.velocity.x =
          moveAxis * profile.airSpeed * LOCOMOTION_CONFIG.DOUBLE_JUMP_HORIZONTAL_RATIO;
      }
      phys.grounded = false;
      phys.groundedPlatformId = null;
      phys.coyoteTicks = 0;
      phys.fastFalling = false;
      phys.wallSliding = false;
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

    // 6. Vertical Gravity & Fast-Fall
    if (!phys.grounded && !jumpedThisTick) {
      if (
        phys.velocity.y > 0 &&
        phys.dropThroughTicks === 0 &&
        !phys.wallSliding &&
        (input.downPressed || input.down)
      ) {
        phys.fastFalling = true;
      }
      const terminalFall = phys.wallSliding
        ? COLLISION_CONFIG.WALL_SLIDE_MAX_FALL_SPEED
        : phys.fastFalling
          ? profile.fastFallSpeed
          : profile.maxFallSpeed;
      const valkyrieGlideScale =
        player.characterId === 'valkyrie' &&
        input.up &&
        phys.velocity.y > 0 &&
        !phys.fastFalling
          ? 0.88
          : 1;
      const nextVy = phys.velocity.y + profile.gravity * valkyrieGlideScale * fixedDt;
      phys.velocity.y =
        phys.velocity.y > terminalFall ? phys.velocity.y : Math.min(terminalFall, nextVy);
    }
  }

  // Airborne gravity during hitstun
  if (!phys.grounded && combat.hitstunTicks > 0 && combat.dodgeTicksRemaining === 0) {
    const nextVy = phys.velocity.y + profile.gravity * fixedDt;
    phys.velocity.y =
      phys.velocity.y > profile.maxFallSpeed
        ? phys.velocity.y
        : Math.min(profile.maxFallSpeed, nextVy);
  }

  // 7. Integrate desired world coordinates prior to SweptCollisionSolver
  phys.position.x += phys.velocity.x * fixedDt;
  phys.position.y += phys.velocity.y * fixedDt;
}

function applyAttackMicroMomentumIfNeeded(player: PlayerRuntime): void {
  const active = player.combat.activeAttack;
  if (!active || active.impulseApplied || player.physics.ledgeTrumpStunTicks > 0) {
    return;
  }

  const def = player.profile.attacks[active.attackId];
  // Trigger micro-momentum on the first active frame of the cut
  if (active.tickInMove < Math.max(1, def.startupTicks - 1)) {
    return;
  }

  active.impulseApplied = true;
  const configuredImpulse =
    def.attackImpulseX ??
    (player.characterId === SAMURAI_BALANCE_CONFIG.CHARACTER_ID
      ? SAMURAI_BALANCE_CONFIG.ATTACK_IMPULSE_X[active.attackId]
      : 0);

  if (configuredImpulse <= 0) {
    return;
  }

  const phys = player.physics;
  if (phys.grounded) {
    const forwardSpeed = Math.max(
      Math.abs(phys.velocity.x) * (Math.sign(phys.velocity.x) === active.facing ? 1 : 0),
      configuredImpulse
    );
    phys.velocity.x = active.facing * Math.min(player.profile.groundSpeed * 1.12, forwardSpeed);
  } else {
    const boosted = phys.velocity.x + active.facing * configuredImpulse * 0.45;
    const cap = player.profile.airSpeed * 1.12;
    phys.velocity.x = Math.max(-cap, Math.min(cap, boosted));
  }
}

function handleLedgeHangActions(
  world: World,
  player: PlayerRuntime,
  input: PlayerInputFrame,
  moveAxis: -1 | 0 | 1
): void {
  const phys = player.physics;
  const ledges = resolveArenaLedges(world.arena);
  const ledge = ledges.find((l) => l.id === phys.grabbedLedgeId);
  if (!ledge) {
    phys.grabbedLedgeId = null;
    return;
  }

  const stageDir: FacingDirection = ledge.side === 'left' ? 1 : -1;

  // 1. Ledge Jump
  if (player.buffer.jumpTicks > 0) {
    phys.grabbedLedgeId = null;
    phys.ledgeReleaseCooldownTicks = LEDGE_CONFIG.RELEASE_COOLDOWN_TICKS;
    phys.velocity.y = player.profile.jumpVelocity;
    phys.velocity.x = moveAxis !== 0 ? moveAxis * player.profile.airSpeed * 0.85 : stageDir * 120;
    phys.jumpsRemaining = Math.max(0, player.profile.maxJumps - 1);
    player.buffer.jumpTicks = 0;

    world.emitEvent({
      type: 'jump',
      tick: world.tick,
      playerId: player.id,
      isDoubleJump: false,
      position: { x: phys.position.x, y: phys.position.y },
    });
    return;
  }

  // 2. Ledge Climb onto Stage
  if (moveAxis === stageDir) {
    phys.grabbedLedgeId = null;
    phys.position.x = ledge.position.x + stageDir * LEDGE_CONFIG.CLIMB_STAND_INSET_X;
    phys.position.y = ledge.position.y;
    phys.previousPosition.x = phys.position.x;
    phys.previousPosition.y = phys.position.y;
    phys.velocity.x = 0;
    phys.velocity.y = 0;
    phys.facing = stageDir;
    phys.grounded = true;
    phys.groundedPlatformId = ledge.platformId;
    phys.jumpsRemaining = player.profile.maxJumps;
    phys.ledgeRegrabCount = 0;
    return;
  }

  // 3. Ledge Drop / Release
  if (input.down || input.downPressed || moveAxis === -stageDir) {
    phys.grabbedLedgeId = null;
    phys.ledgeReleaseCooldownTicks = LEDGE_CONFIG.RELEASE_COOLDOWN_TICKS;
    phys.jumpsRemaining = Math.max(0, player.profile.maxJumps - 1);
    if (input.down || input.downPressed) {
      phys.velocity.y = COLLISION_CONFIG.DROP_THROUGH_INITIAL_VY;
    }
  }
}
