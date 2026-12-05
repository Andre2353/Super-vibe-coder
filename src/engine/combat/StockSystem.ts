import type { World } from '../core/World';
import { isOutsideBlastZone } from '../physics/CollisionSystem';
import type { PlayerRuntime, Vector2 } from '../types';

export const RESPAWN_INVULNERABILITY_TICKS = 120; // 2.0s at 60 Hz
export const RESPAWN_PLATFORM_DURATION_TICKS = 180; // 3.0s max at 60 Hz

/**
 * Evaluates Blast Zone eliminations, stock removal, respawn with 120-tick
 * invulnerability on a temporary aerial platform, and deterministic match outcomes
 * (including simultaneous final-stock KO -> DRAW).
 */
export function resolveBlastZonesAndMatchOutcome(world: World): void {
  const bz = world.arena.blastZones;
  const eliminatedThisTick: PlayerRuntime[] = [];

  for (const player of world.players) {
    if (player.currentAction === 'ko') {
      continue;
    }
    if (isOutsideBlastZone(player.physics.position, bz)) {
      eliminatedThisTick.push(player);
    }
  }

  if (eliminatedThisTick.length === 0) {
    return;
  }

  for (const player of eliminatedThisTick) {
    const koPos = { x: player.physics.position.x, y: player.physics.position.y };
    const blastDir = computeInwardBlastDirection(koPos, bz);

    player.combat.stocks = Math.max(0, player.combat.stocks - 1);
    player.combat.activeAttack = null;
    player.combat.activeSpecial = null;
    player.combat.reflectActiveTicks = 0;
    player.combat.castFlashTicks = 0;
    player.combat.dodgeTicksRemaining = 0;
    player.combat.hitstunTicks = 0;
    player.combat.diWindowTicks = 0;
    player.combat.lastLaunchVector = { x: 0, y: 0 };

    world.emitEvent({
      type: 'ko',
      tick: world.tick,
      playerId: player.id,
      stocksRemaining: player.combat.stocks,
      position: koPos,
      blastDirection: blastDir,
    });

    if (player.combat.stocks > 0) {
      respawnPlayer(world, player);
    } else {
      player.currentAction = 'ko';
      player.physics.velocity.x = 0;
      player.physics.velocity.y = 0;
    }
  }

  const [p1, p2] = world.players;
  if (p1.combat.stocks <= 0 && p2.combat.stocks <= 0) {
    world.phase = 'finished';
    world.outcome = 'draw';
    world.winnerId = null;
    world.emitEvent({
      type: 'match_ended',
      tick: world.tick,
      outcome: 'draw',
      winnerId: null,
    });
  } else if (p1.combat.stocks <= 0) {
    world.phase = 'finished';
    world.outcome = 'p2_win';
    world.winnerId = 2;
    world.emitEvent({
      type: 'match_ended',
      tick: world.tick,
      outcome: 'p2_win',
      winnerId: 2,
    });
  } else if (p2.combat.stocks <= 0) {
    world.phase = 'finished';
    world.outcome = 'p1_win';
    world.winnerId = 1;
    world.emitEvent({
      type: 'match_ended',
      tick: world.tick,
      outcome: 'p1_win',
      winnerId: 1,
    });
  }
}

function respawnPlayer(world: World, player: PlayerRuntime): void {
  const respawnPoint = world.arena.respawnPoints[player.id - 1]!;
  const opponent = world.players[player.id === 1 ? 1 : 0]!;

  player.physics.position.x = respawnPoint.x;
  player.physics.position.y = respawnPoint.y;
  player.physics.previousPosition.x = respawnPoint.x;
  player.physics.previousPosition.y = respawnPoint.y;
  player.physics.velocity.x = 0;
  player.physics.velocity.y = 0;
  player.physics.grounded = true;
  player.physics.groundedPlatformId = `respawn_p${player.id}`;
  player.physics.fastFalling = false;
  player.physics.dropThroughTicks = 0;
  player.physics.jumpsRemaining = player.profile.maxJumps;
  player.physics.facing = opponent.physics.position.x >= respawnPoint.x ? 1 : -1;

  player.combat.damage = 0;
  player.combat.invulnerabilityTicks = RESPAWN_INVULNERABILITY_TICKS;
  player.combat.respawnPlatformTicks = RESPAWN_PLATFORM_DURATION_TICKS;
  player.combat.respawnCenter = { x: respawnPoint.x, y: respawnPoint.y };
  player.combat.hurtFlashTicks = 0;

  player.buffer.jumpTicks = 0;
  player.buffer.attackTicks = 0;
  player.buffer.attackKind = null;
  player.buffer.specialTicks = 0;
  player.buffer.dodgeTicks = 0;

  world.emitEvent({
    type: 'respawn',
    tick: world.tick,
    playerId: player.id,
    position: { x: respawnPoint.x, y: respawnPoint.y },
  });
}

function computeInwardBlastDirection(
  pos: Vector2,
  bz: World['arena']['blastZones']
): Vector2 {
  let dx = 0;
  let dy = 0;
  if (pos.x < bz.left) dx = 1;
  else if (pos.x > bz.right) dx = -1;
  if (pos.y < bz.top) dy = 1;
  else if (pos.y > bz.bottom) dy = -1;

  const len = Math.hypot(dx, dy) || 1;
  return { x: dx / len, y: dy / len };
}

export function syncPlayerActionAndSpriteStates(world: World): void {
  for (const player of world.players) {
    if (player.combat.stocks <= 0) {
      player.currentAction = 'ko';
      player.animationState = 'HURT';
      continue;
    }

    const prevAction = player.currentAction;

    if (player.combat.hitstunTicks > 0) {
      player.currentAction = 'hitstun';
      player.animationState = 'HURT';
    } else if (player.combat.activeAttack !== null || player.combat.activeSpecial !== null) {
      player.currentAction = 'attack';
      player.animationState = 'ATTACK';
    } else if (player.combat.dodgeTicksRemaining > 0) {
      player.currentAction = 'dodge';
      player.animationState = player.physics.grounded ? 'RUN' : 'JUMP';
    } else if (player.combat.respawnPlatformTicks > 0 && player.physics.grounded) {
      player.currentAction = 'respawn';
      player.animationState = 'IDLE';
    } else if (!player.physics.grounded) {
      player.currentAction = player.physics.velocity.y < 0 ? 'jump' : 'fall';
      player.animationState = 'JUMP';
    } else if (Math.abs(player.physics.velocity.x) > 22) {
      player.currentAction = 'run';
      player.animationState = 'RUN';
    } else {
      player.currentAction = 'idle';
      player.animationState = 'IDLE';
    }

    if (player.currentAction !== prevAction) {
      player.stateTicks = 0;
    } else {
      player.stateTicks += 1;
    }
  }
}
