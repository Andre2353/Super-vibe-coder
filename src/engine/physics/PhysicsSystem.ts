import { getArenaById, resolveArenaLedges } from '../../data/arenas';
import { getActiveArenaPlatforms } from '../arena/DynamicArenaSystem';
import { onPassiveAerialLanded } from '../combat/PassiveSystem';
import { KNOCKBACK_CONFIG, RESPAWN_CONFIG } from '../config/CombatConfig';
import { LOCOMOTION_CONFIG } from '../config/PhysicsConfig';
import type { World } from '../core/World';
import { createEmptyInputFrame } from '../input/InputManager';
import type { PlayerInputFrame, PlayerRuntime, PlayerSlot } from '../types';
import { stepFighterLocomotion } from './LocomotionSystem';
import {
  applyLedgeTrumpDisplacement,
  solveFighterEnvironmentCollision,
} from './SweptCollisionSolver';

const EMPTY_INPUT = createEmptyInputFrame();

/**
 * Orchestrates 60 Hz deterministic fighter kinematics, swept stage collision,
 * Ledge Snap / Ledge Trump resolution, local per-fighter hitstop freeze,
 * and soft player-vs-player body separation in canonical slot order.
 */
export function stepPhysicsSystem(
  world: World,
  inputs: readonly PlayerInputFrame[],
  fixedDt: number
): void {
  const arena = world.arena.id ? world.arena : getArenaById('bastilha_flutuante');
  const activePlatforms = getActiveArenaPlatforms(world);
  const collisionArena =
    activePlatforms === arena.platforms
      ? arena
      : { ...arena, platforms: [...activePlatforms] };
  const arenaLedges = resolveArenaLedges(collisionArena);

  // Build live ledge occupancy map from authoritative WorldState (never mutating arena config)
  const occupiedLedges = new Map<string, PlayerSlot>();
  for (const p of world.players) {
    if (p.currentAction !== 'ko' && !p.eliminated && p.physics.grabbedLedgeId !== null) {
      occupiedLedges.set(p.physics.grabbedLedgeId, p.id);
    }
  }

  for (let i = 0; i < world.players.length; i++) {
    const player = world.players[i]!;
    const input = inputs[i] ?? EMPTY_INPUT;

    player.physics.previousPosition.x = player.physics.position.x;
    player.physics.previousPosition.y = player.physics.position.y;

    if (player.currentAction === 'ko' || player.eliminated) {
      continue;
    }

    // Per-entity Local Hitstop (Decision 3): freeze only involved fighters while others keep 60Hz motion
    if (player.combat.hitstopTicks > 0) {
      player.combat.hitstopTicks -= 1;
      continue;
    }

    if (player.physics.dropThroughTicks > 0) {
      player.physics.dropThroughTicks -= 1;
    }
    if (player.combat.landSquashTicks > 0) {
      player.combat.landSquashTicks -= 1;
    }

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

    const priorLedgeId = player.physics.grabbedLedgeId;
    stepFighterLocomotion(world, player, input, fixedDt);

    if (priorLedgeId !== null && player.physics.grabbedLedgeId === null) {
      occupiedLedges.delete(priorLedgeId);
    }

    const horizontalAxis = ((input.right ? 1 : 0) - (input.left ? 1 : 0)) as -1 | 0 | 1;
    const canGrabLedge =
      player.combat.hitstunTicks === 0 &&
      player.combat.activeAttack === null &&
      player.combat.activeSpecial === null &&
      player.combat.dodgeTicksRemaining === 0;

    const collision = solveFighterEnvironmentCollision(
      player,
      collisionArena,
      {
        horizontalAxis,
        holdingDown: input.down || input.downPressed,
        canGrabLedge,
      },
      occupiedLedges
    );

    if (collision.snappedLedgeId !== null) {
      if (collision.trumpedPlayerId !== null) {
        const trumped = world.getPlayerById(collision.trumpedPlayerId);
        const ledgeObj = arenaLedges.find((l) => l.id === collision.snappedLedgeId);
        if (trumped && ledgeObj) {
          applyLedgeTrumpDisplacement(trumped, ledgeObj);
        }
      }
      occupiedLedges.set(collision.snappedLedgeId, player.id);

      world.emitEvent({
        type: 'ledge_grab',
        tick: world.tick,
        playerId: player.id,
        ledgeId: collision.snappedLedgeId,
        trumpedPlayerId: collision.trumpedPlayerId,
        position: { x: player.physics.position.x, y: player.physics.position.y },
      });
    }

    if (collision.landed) {
      player.combat.landSquashTicks = RESPAWN_CONFIG.LAND_SQUASH_TICKS;
      if (player.combat.activeAttack) {
        const moveDef = player.profile.attacks[player.combat.activeAttack.attackId];
        if (moveDef.aerial) {
          player.combat.landingLagTicks =
            moveDef.landingLagTicks ?? KNOCKBACK_CONFIG.DEFAULT_LANDING_LAG_TICKS;
          player.combat.activeAttack = null;
          onPassiveAerialLanded(player);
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

function resolveSoftPlayerSeparation(
  p1: PlayerRuntime,
  p2: PlayerRuntime,
  fixedDt: number
): void {
  if (
    p1.currentAction === 'ko' ||
    p2.currentAction === 'ko' ||
    p1.combat.hitstopTicks > 0 ||
    p2.combat.hitstopTicks > 0 ||
    p1.physics.grabbedLedgeId !== null ||
    p2.physics.grabbedLedgeId !== null ||
    p1.combat.dodgeTicksRemaining > 0 ||
    p2.combat.dodgeTicksRemaining > 0
  ) {
    return;
  }

  const minDistance =
    (p1.profile.hurtbox.width + p2.profile.hurtbox.width) *
    LOCOMOTION_CONFIG.SOFT_SEPARATION_WIDTH_RATIO;
  const dy = Math.abs(p1.physics.position.y - p2.physics.position.y);
  const verticalThreshold =
    Math.min(p1.profile.hurtbox.height, p2.profile.hurtbox.height) *
    LOCOMOTION_CONFIG.SOFT_SEPARATION_HEIGHT_RATIO;
  if (dy > verticalThreshold) {
    return;
  }

  const dx = p2.physics.position.x - p1.physics.position.x;
  const absDx = Math.abs(dx);
  if (absDx >= minDistance) {
    return;
  }

  const dir = dx === 0 ? 1 : Math.sign(dx);
  const push = Math.min(
    (minDistance - absDx) * 0.5,
    LOCOMOTION_CONFIG.PLAYER_PUSH_FORCE * fixedDt
  );
  p1.physics.position.x -= dir * push;
  p2.physics.position.x += dir * push;
}
