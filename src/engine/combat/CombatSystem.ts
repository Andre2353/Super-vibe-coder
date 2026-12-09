import { canTeamDamageTeam, findNearestLivingEnemy } from '../core/TeamConfig';
import type { World } from '../core/World';
import { createEmptyInputFrame } from '../input/InputManager';
import { sweptAABBIntersects } from '../physics/CollisionSystem';
import {
  calculateHitstunTicks,
  calculateLaunchSpeed,
  calculateLaunchVector,
  DI_WINDOW_TICKS,
} from '../physics/KnockbackSystem';
import type {
  AttackKind,
  PlayerInputFrame,
  PlayerRuntime,
  PlayerSlot,
  Vector2,
} from '../types';
import { applyPercentageDamage } from './DamageSystem';
import {
  evaluatePlayerActiveHitbox,
  getAttackTotalTicks,
  type ActiveHitboxSnapshot,
} from './HitboxSystem';
import { evaluatePlayerHurtbox } from './HurtboxSystem';
import {
  RESPAWN_INVULNERABILITY_TICKS,
  RESPAWN_PLATFORM_DURATION_TICKS,
  resolveBlastZonesAndMatchOutcome,
  syncPlayerActionAndSpriteStates,
} from './StockSystem';

export {
  RESPAWN_INVULNERABILITY_TICKS,
  RESPAWN_PLATFORM_DURATION_TICKS,
  syncPlayerActionAndSpriteStates,
};

export const INPUT_BUFFER_WINDOW_TICKS = 5;

interface PendingHitResolution {
  attacker: PlayerRuntime;
  target: PlayerRuntime;
  hitbox: ActiveHitboxSnapshot;
  contactPoint: Vector2;
}

const EMPTY_INPUT = createEmptyInputFrame();

export function bufferCombatInputs(
  world: World,
  inputs: readonly PlayerInputFrame[]
): void {
  for (let i = 0; i < world.players.length; i++) {
    const player = world.players[i]!;
    const input = inputs[i] ?? EMPTY_INPUT;
    const buf = player.buffer;

    if (buf.jumpTicks > 0) buf.jumpTicks -= 1;
    if (buf.dropTicks > 0) buf.dropTicks -= 1;
    if (buf.attackTicks > 0) buf.attackTicks -= 1;
    if (buf.dodgeTicks > 0) buf.dodgeTicks -= 1;

    if (input.jumpPressed) {
      buf.jumpTicks = INPUT_BUFFER_WINDOW_TICKS;
    }
    if (input.downPressed) {
      buf.dropTicks = INPUT_BUFFER_WINDOW_TICKS;
    }
    if (input.heavyAttackPressed) {
      buf.attackKind = 'heavy';
      buf.attackTicks = INPUT_BUFFER_WINDOW_TICKS;
    } else if (input.quickAttackPressed) {
      buf.attackKind = 'quick';
      buf.attackTicks = INPUT_BUFFER_WINDOW_TICKS;
    }
    if (input.dodgePressed) {
      buf.dodgeTicks = INPUT_BUFFER_WINDOW_TICKS;
    }
  }
}

export function stepPrePhysicsCombatStates(
  world: World,
  inputs: readonly PlayerInputFrame[]
): void {
  for (let i = 0; i < world.players.length; i++) {
    const player = world.players[i]!;
    const opponent = findNearestLivingEnemy(world.players, player, world.friendlyFire);
    const input = inputs[i] ?? EMPTY_INPUT;

    if (player.currentAction === 'ko') {
      continue;
    }

    const combat = player.combat;

    if (combat.invulnerabilityTicks > 0) {
      combat.invulnerabilityTicks -= 1;
    }
    if (combat.hurtFlashTicks > 0) {
      combat.hurtFlashTicks -= 1;
    }
    if (combat.dodgeCooldownTicks > 0) {
      combat.dodgeCooldownTicks -= 1;
    }

    if (combat.hitstunTicks > 0) {
      combat.hitstunTicks -= 1;
      if (combat.diWindowTicks > 0) {
        combat.diWindowTicks -= 1;
      }
    }

    if (combat.dodgeTicksRemaining > 0) {
      combat.dodgeTicksRemaining -= 1;
      const elapsedDodge = player.profile.dodgeDurationTicks - combat.dodgeTicksRemaining;
      const inDodgeIframes =
        elapsedDodge >= player.profile.dodgeInvulnStartTick &&
        elapsedDodge <= player.profile.dodgeInvulnEndTick;

      if (inDodgeIframes && combat.invulnerabilityTicks < 1) {
        combat.invulnerabilityTicks = 1;
      }
      // Always guarantee activeAttack cannot freeze if a dodge overlaps
      combat.activeAttack = null;
      continue;
    }

    if (combat.activeAttack) {
      // Never allow an attack to freeze if hitstun or dodge interrupts it
      if (combat.hitstunTicks > 0 || combat.dodgeTicksRemaining > 0) {
        combat.activeAttack = null;
      } else {
        combat.activeAttack.tickInMove += 1;
        const def = player.profile.attacks[combat.activeAttack.attackId];
        const totalTicks = getAttackTotalTicks(def);
        const inLateRecovery =
          combat.activeAttack.tickInMove >=
          def.startupTicks + def.activeTicks + Math.ceil(def.recoveryTicks * 0.55);

        if (combat.activeAttack.tickInMove >= totalTicks || combat.activeAttack.tickInMove > 45) {
          combat.activeAttack = null;
        } else if (inLateRecovery && player.buffer.dodgeTicks > 0 && combat.dodgeCooldownTicks === 0) {
          // Allow crisp dodge-cancel during late recovery so attacks never feel stuck
          combat.activeAttack = null;
          startPlayerDodge(world, player, input);
          continue;
        } else {
          continue;
        }
      }
    }

    if (combat.hitstunTicks > 0 || combat.activeSpecial !== null) {
      continue;
    }

    const moveAxis = (input.right ? 1 : 0) - (input.left ? 1 : 0);
    if (moveAxis === 0 && player.physics.grounded && opponent) {
      const dx = opponent.physics.position.x - player.physics.position.x;
      if (Math.abs(dx) > 4) {
        player.physics.facing = dx >= 0 ? 1 : -1;
      }
    }

    if (player.buffer.dodgeTicks > 0 && combat.dodgeCooldownTicks === 0) {
      startPlayerDodge(world, player, input);
      continue;
    }

    if (player.buffer.attackTicks > 0 && player.buffer.attackKind !== null) {
      startPlayerAttack(world, player, opponent, input, player.buffer.attackKind);
    }
  }
}

function startPlayerDodge(
  world: World,
  player: PlayerRuntime,
  input: PlayerInputFrame
): void {
  const moveX = (input.right ? 1 : 0) - (input.left ? 1 : 0);
  const moveY = (input.down ? 1 : 0) - (input.up ? 1 : 0);

  const dirX = moveX !== 0 ? moveX : player.physics.facing;
  const dirY = !player.physics.grounded && moveY !== 0 ? moveY * 0.55 : 0;

  player.physics.facing = dirX >= 0 ? 1 : -1;
  player.combat.dodgeDirection = { x: dirX, y: dirY };
  player.combat.dodgeTicksRemaining = player.profile.dodgeDurationTicks;
  player.combat.dodgeCooldownTicks =
    player.profile.dodgeDurationTicks + player.profile.dodgeCooldownTicks;
  player.combat.respawnPlatformTicks = 0;

  if (player.profile.dodgeInvulnStartTick <= 1) {
    player.combat.invulnerabilityTicks = Math.max(
      player.combat.invulnerabilityTicks,
      player.profile.dodgeInvulnEndTick
    );
  }

  player.buffer.dodgeTicks = 0;
  world.emitEvent({
    type: 'dodge',
    tick: world.tick,
    playerId: player.id,
    position: { x: player.physics.position.x, y: player.physics.position.y },
    direction: player.physics.facing,
  });
}

function startPlayerAttack(
  world: World,
  player: PlayerRuntime,
  opponent: PlayerRuntime | null,
  input: PlayerInputFrame,
  strength: 'quick' | 'heavy'
): void {
  const moveAxis = (input.right ? 1 : 0) - (input.left ? 1 : 0);
  if (moveAxis !== 0) {
    player.physics.facing = moveAxis > 0 ? 1 : -1;
  } else if (player.physics.grounded && opponent) {
    const dx = opponent.physics.position.x - player.physics.position.x;
    if (Math.abs(dx) > 2) {
      player.physics.facing = dx >= 0 ? 1 : -1;
    }
  }

  const aerial = !player.physics.grounded;
  const attackId: AttackKind = aerial
    ? strength === 'heavy'
      ? 'air_heavy'
      : 'air_light'
    : strength === 'heavy'
      ? 'ground_heavy'
      : 'ground_light';

  player.combat.activeAttack = {
    instanceId: world.allocateAttackInstanceId(),
    attackId,
    tickInMove: 0,
    facing: player.physics.facing,
  };
  player.combat.respawnPlatformTicks = 0;
  player.buffer.attackTicks = 0;
  player.buffer.attackKind = null;

  world.emitEvent({
    type: 'attack_started',
    tick: world.tick,
    playerId: player.id,
    attackId,
    aerial,
    position: { x: player.physics.position.x, y: player.physics.position.y },
    facing: player.physics.facing,
  });
}

export function resolveCombatHitsAndBlastZones(world: World): void {
  const pendingHits: PendingHitResolution[] = [];

  const checkPair = (attacker: PlayerRuntime, target: PlayerRuntime): void => {
    if (
      attacker.id === target.id ||
      attacker.currentAction === 'ko' ||
      target.currentAction === 'ko' ||
      !canTeamDamageTeam(attacker.team, target.team, world.friendlyFire)
    ) {
      return;
    }

    const hitbox = evaluatePlayerActiveHitbox(attacker);
    if (!hitbox) {
      return;
    }

    const hurtbox = evaluatePlayerHurtbox(target);
    if (hurtbox.invulnerable) {
      return;
    }

    const hitTargets = world.hitRegistry.get(hitbox.instanceId);
    if (!hitbox.attack.multiHit && hitTargets?.has(target.id)) {
      return;
    }

    const hitDetected =
      sweptAABBIntersects(hitbox.previous, hitbox.current, hurtbox.current) ||
      sweptAABBIntersects(hurtbox.previous, hurtbox.current, hitbox.current);

    if (!hitDetected) {
      return;
    }

    const contactPoint: Vector2 = {
      x:
        (hitbox.current.x +
          hitbox.current.width * 0.5 +
          hurtbox.current.x +
          hurtbox.current.width * 0.5) *
        0.5,
      y:
        (hitbox.current.y +
          hitbox.current.height * 0.5 +
          hurtbox.current.y +
          hurtbox.current.height * 0.5) *
        0.5,
    };

    pendingHits.push({ attacker, target, hitbox, contactPoint });
  };

  for (const attacker of world.players) {
    for (const target of world.players) {
      if (attacker.id !== target.id) {
        checkPair(attacker, target);
      }
    }
  }

  let maxHitstopThisTick = 0;

  for (const hit of pendingHits) {
    const { attacker, target, hitbox, contactPoint } = hit;
    let hitSet = world.hitRegistry.get(hitbox.instanceId);
    if (!hitSet) {
      hitSet = new Set<PlayerSlot>();
      world.hitRegistry.set(hitbox.instanceId, new Set<PlayerSlot>());
      hitSet = world.hitRegistry.get(hitbox.instanceId)!;
    }
    hitSet.add(target.id);

    const newDamage = applyPercentageDamage(target.combat.damage, hitbox.attack.damage);
    target.combat.damage = newDamage;
    target.lastHitById = attacker.id;
    attacker.stats.damageDealt += hitbox.attack.damage;

    const launchSpeed = calculateLaunchSpeed(
      hitbox.attack.baseKB,
      newDamage,
      hitbox.attack.kbScaling,
      target.profile.weight
    );
    const launchVector = calculateLaunchVector(
      launchSpeed,
      hitbox.attack.launchAngle,
      hitbox.facing
    );
    const hitstunTicks = calculateHitstunTicks(launchSpeed);

    target.physics.velocity.x = launchVector.x;
    target.physics.velocity.y = launchVector.y;
    target.physics.grounded = false;
    target.physics.groundedPlatformId = null;
    target.physics.fastFalling = false;

    target.combat.lastLaunchVector = launchVector;
    target.combat.hitstunTicks = hitstunTicks;
    target.combat.totalHitstunTicks = hitstunTicks;
    target.combat.diWindowTicks = Math.min(DI_WINDOW_TICKS, hitstunTicks);
    target.combat.activeAttack = null;
    target.combat.activeSpecial = null;
    target.combat.reflectActiveTicks = 0;
    target.combat.castFlashTicks = 0;
    target.combat.dodgeTicksRemaining = 0;
    target.combat.respawnPlatformTicks = 0;
    target.combat.hurtFlashTicks = 8;

    maxHitstopThisTick = Math.max(maxHitstopThisTick, hitbox.attack.hitstopTicks);

    world.emitEvent({
      type: 'hit_landed',
      tick: world.tick,
      attackerId: attacker.id,
      targetId: target.id,
      attackId: hitbox.attack.id,
      damageDealt: hitbox.attack.damage,
      resultingDamage: newDamage,
      launchSpeed,
      launchVector,
      hitstopTicks: hitbox.attack.hitstopTicks,
      contactPoint,
    });
  }

  if (maxHitstopThisTick > 0) {
    world.hitstopTicksRemaining = Math.max(world.hitstopTicksRemaining, maxHitstopThisTick);
  }

  resolveBlastZonesAndMatchOutcome(world);
  syncPlayerActionAndSpriteStates(world);
}
