import {
  onArenaKoOccurred,
  resolveDynamicRespawnPoint,
} from '../arena/DynamicArenaSystem';
import { RESPAWN_CONFIG, SPECIAL_COOLDOWN_CONFIG } from '../config/CombatConfig';
import { LOCOMOTION_CONFIG } from '../config/PhysicsConfig';
import {
  computeTeamIndexMap,
  findNearestLivingEnemy,
  resolveFighterRespawnPoint,
} from '../core/TeamConfig';
import type { World } from '../core/World';
import { isOutsideBlastZone } from '../physics/CollisionSystem';
import type { ArenaHazardCause, PlayerRuntime, PlayerSlot, Vector2 } from '../types';

export const RESPAWN_INVULNERABILITY_TICKS = RESPAWN_CONFIG.INVULNERABILITY_TICKS;
export const RESPAWN_PLATFORM_DURATION_TICKS = RESPAWN_CONFIG.PLATFORM_DURATION_TICKS;

/**
 * Evaluates Blast Zone eliminations, KO attribution, stock removal, staggered team
 * respawns with 120-tick invulnerability, and Team Victory condition.
 */
export function resolveBlastZonesAndMatchOutcome(world: World): void {
  const baseBz = world.arena.blastZones;
  const bz = world.dynamicArena.enabled
    ? { ...baseBz, bottom: Math.min(baseBz.bottom, world.dynamicArena.dynamicBlastBottomY) }
    : baseBz;
  const eliminatedThisTick: PlayerRuntime[] = [];

  for (const player of world.players) {
    if (player.currentAction === 'ko' || player.eliminated) {
      continue;
    }
    const playerBz =
      world.dynamicArena.enabled &&
      !(world.arena.id === 'forja_vulcanica' && player.characterId === 'golem')
        ? bz
        : baseBz;
    if (isOutsideBlastZone(player.physics.position, playerBz)) {
      eliminatedThisTick.push(player);
    }
  }

  if (eliminatedThisTick.length === 0) {
    return;
  }

  const teamIndices = computeTeamIndexMap(world.players);

  for (const player of eliminatedThisTick) {
    const koPos = { x: player.physics.position.x, y: player.physics.position.y };
    const playerBz =
      world.dynamicArena.enabled &&
      !(world.arena.id === 'forja_vulcanica' && player.characterId === 'golem')
        ? bz
        : baseBz;
    const blastDir = computeInwardBlastDirection(koPos, playerBz);

    let killerId: PlayerSlot | null = null;
    if (player.lastHitById !== null && player.lastHitByTicksRemaining > 0) {
      const killer = world.getPlayerById(player.lastHitById);
      if (killer && killer.team !== player.team) {
        killer.stats.kos += 1;
        killerId = killer.id;
      }
    }
    const cause: ArenaHazardCause = player.lastHazardCause ?? 'blast';
    player.lastHitById = null;
    player.lastHitByTicksRemaining = 0;
    player.lastHazardCause = null;

    player.combat.stocks = Math.max(0, player.combat.stocks - 1);
    player.combat.hitstopTicks = 0;
    player.combat.activeAttack = null;
    player.combat.activeSpecial = null;
    player.combat.reflectActiveTicks = 0;
    player.combat.castFlashTicks = 0;
    player.combat.dodgeTicksRemaining = 0;
    player.combat.hitstunTicks = 0;
    player.combat.diWindowTicks = 0;
    player.combat.lastLaunchVector = { x: 0, y: 0 };
    player.combat.hurtFlashTicks = 0;
    player.combat.landingLagTicks = 0;
    player.combat.passiveStacks = 0;
    player.combat.passiveTimerTicks = 0;
    player.combat.passiveCooldownTicks = 0;
    player.physics.dashPivotTicks = 0;
    player.physics.grabbedLedgeId = null;
    player.physics.wallSliding = false;

    onArenaKoOccurred(world);
    world.emitEvent({
      type: 'ko',
      tick: world.tick,
      playerId: player.id,
      stocksRemaining: player.combat.stocks,
      position: koPos,
      blastDirection: blastDir,
      killerId,
      cause,
    });

    if (player.combat.stocks > 0) {
      respawnPlayer(world, player, teamIndices.get(player.id) ?? 0);
    } else {
      player.eliminated = true;
      player.currentAction = 'ko';
      player.physics.velocity.x = 0;
      player.physics.velocity.y = 0;
    }
  }

  const hasBlueTeam = world.players.some((p) => p.team === 'blue');
  const hasRedTeam = world.players.some((p) => p.team === 'red');
  const blueAlive = world.players.some((p) => p.team === 'blue' && p.combat.stocks > 0);
  const redAlive = world.players.some((p) => p.team === 'red' && p.combat.stocks > 0);

  if (!blueAlive && !redAlive) {
    world.phase = 'finished';
    world.outcome = 'draw';
    world.winnerId = null;
    world.winnerTeam = null;
    world.emitEvent({
      type: 'match_ended',
      tick: world.tick,
      outcome: 'draw',
      winnerId: null,
      winnerTeam: null,
    });
  } else if (hasBlueTeam && !blueAlive && hasRedTeam) {
    const isClassic1v1 = world.players.length === 2;
    world.phase = 'finished';
    world.outcome = isClassic1v1 ? 'p2_win' : 'red_win';
    world.winnerId = isClassic1v1 ? 2 : null;
    world.winnerTeam = 'red';
    world.emitEvent({
      type: 'match_ended',
      tick: world.tick,
      outcome: world.outcome,
      winnerId: world.winnerId,
      winnerTeam: 'red',
    });
  } else if (hasRedTeam && !redAlive && hasBlueTeam) {
    const isClassic1v1 = world.players.length === 2;
    world.phase = 'finished';
    world.outcome = isClassic1v1 ? 'p1_win' : 'blue_win';
    world.winnerId = isClassic1v1 ? 1 : null;
    world.winnerTeam = 'blue';
    world.emitEvent({
      type: 'match_ended',
      tick: world.tick,
      outcome: world.outcome,
      winnerId: world.winnerId,
      winnerTeam: 'blue',
    });
  }
}

function respawnPlayer(world: World, player: PlayerRuntime, indexInTeam: number): void {
  const rawRespawnPoint = resolveFighterRespawnPoint(
    world.arena,
    player.team,
    indexInTeam,
    world.players.length
  );
  const respawnPoint = resolveDynamicRespawnPoint(world, rawRespawnPoint);
  const nearestEnemy = findNearestLivingEnemy(world.players, player, world.friendlyFire);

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
  player.physics.coyoteTicks = LOCOMOTION_CONFIG.COYOTE_TIME_TICKS;
  player.physics.initialDashTicks = 0;
  player.physics.dashPivotTicks = 0;
  player.physics.wallSliding = false;
  player.physics.wallNormalX = 0;
  player.physics.wallJumpLockoutTicks = 0;
  player.physics.grabbedLedgeId = null;
  player.physics.ledgeRegrabCount = 0;
  player.physics.ledgeReleaseCooldownTicks = 0;
  player.physics.ledgeTrumpStunTicks = 0;
  player.physics.jumpsRemaining = player.profile.maxJumps;
  player.physics.facing = nearestEnemy
    ? nearestEnemy.physics.position.x >= respawnPoint.x
      ? 1
      : -1
    : player.team === 'blue'
      ? 1
      : -1;

  player.combat.damage = 0;
  player.combat.hitstopTicks = 0;
  player.combat.invulnerabilityTicks = RESPAWN_INVULNERABILITY_TICKS;
  player.combat.respawnPlatformTicks = RESPAWN_PLATFORM_DURATION_TICKS;
  player.combat.respawnCenter = { x: respawnPoint.x, y: respawnPoint.y };
  player.combat.hurtFlashTicks = 0;
  player.combat.landingLagTicks = 0;
  player.combat.passiveStacks = 0;
  player.combat.passiveTimerTicks = 0;
  player.combat.passiveCooldownTicks = 0;
  player.combat.passiveAnchorX = respawnPoint.x;
  player.combat.passiveAnchorY = respawnPoint.y;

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
    if (player.combat.stocks <= 0 || player.eliminated) {
      player.eliminated = true;
      player.currentAction = 'ko';
      player.animationState = 'ko';
      continue;
    }

    if (player.combat.hitstopTicks > 0) {
      continue;
    }

    const prevAction = player.currentAction;

    if (player.combat.hitstunTicks > 0) {
      const launchSpeed = Math.hypot(
        player.combat.lastLaunchVector.x,
        player.combat.lastLaunchVector.y
      );
      player.currentAction =
        launchSpeed >= SPECIAL_COOLDOWN_CONFIG.TUMBLE_LAUNCH_SPEED_THRESHOLD
          ? 'tumble'
          : 'hitstun';
    } else if (
      player.combat.activeSpecial !== null &&
      player.combat.activeSpecial.tickInMove < player.profile.special.startupTicks
    ) {
      player.currentAction = 'special_windup';
    } else if (player.combat.activeSpecial !== null) {
      player.currentAction = 'special_active';
    } else if (player.combat.activeAttack !== null) {
      player.currentAction = 'attack';
    } else if (player.physics.grabbedLedgeId !== null) {
      player.currentAction = 'ledge_hang';
    } else if (player.physics.wallSliding) {
      player.currentAction = 'wall_slide';
    } else if (player.combat.dodgeTicksRemaining > 0) {
      player.currentAction = player.physics.grounded ? 'dodge' : 'air_dodge';
    } else if (player.combat.landingLagTicks > 0) {
      player.currentAction = 'landing_lag';
    } else if (player.combat.respawnPlatformTicks > 0 && player.physics.grounded) {
      player.currentAction = 'respawn';
    } else if (!player.physics.grounded) {
      player.currentAction =
        player.physics.velocity.y < 0
          ? 'jump_up'
          : player.physics.fastFalling
            ? 'fast_fall'
            : 'fall';
    } else if (player.physics.dashPivotTicks > 0) {
      player.currentAction = 'dash_pivot';
    } else if (
      player.physics.initialDashTicks > 0 &&
      Math.abs(player.physics.velocity.x) > LOCOMOTION_CONFIG.RUN_ANIMATION_MIN_SPEED
    ) {
      player.currentAction = 'dash_start';
    } else if (Math.abs(player.physics.velocity.x) > LOCOMOTION_CONFIG.RUN_ANIMATION_MIN_SPEED) {
      player.currentAction = 'run';
    } else {
      player.currentAction = 'idle';
    }

    // 1:1 parity between gameplay action state and dedicated 19-frame spritesheet state
    player.animationState = player.currentAction;

    if (player.currentAction !== prevAction) {
      player.stateTicks = 0;
    } else {
      player.stateTicks += 1;
    }
  }
}
