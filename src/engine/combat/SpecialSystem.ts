import {
  INPUT_BUFFER_CONFIG,
  KO_ATTRIBUTION_WINDOW_TICKS,
  RESPAWN_CONFIG,
} from '../config/CombatConfig';
import { canTeamDamageTeam, findNearestLivingEnemy } from '../core/TeamConfig';
import type { World } from '../core/World';
import { createEmptyInputFrame } from '../input/InputManager';
import { sweptAABBIntersects } from '../physics/CollisionSystem';
import {
  applyCompetitiveHitstop,
  calculateHitstunTicks,
  calculateLaunchSpeed,
  calculateLaunchVector,
  DI_WINDOW_TICKS,
} from '../physics/KnockbackSystem';
import type {
  AABB,
  FacingDirection,
  PlayerInputFrame,
  PlayerRuntime,
  PlayerSlot,
  Vector2,
} from '../types';
import { applyPercentageDamage } from './DamageSystem';
import { evaluatePlayerHurtbox } from './HurtboxSystem';
import {
  applyPassiveReactiveHit,
  computePassiveIncomingModifiers,
  computePassiveOutgoingModifiers,
  onPassiveHitConfirmed,
} from './PassiveSystem';
import { countActiveProjectilesForPlayer, spawnSpecialProjectiles } from './ProjectileSystem';

const SPECIAL_BUFFER_TICKS = INPUT_BUFFER_CONFIG.BUFFER_WINDOW_TICKS;
const EMPTY_INPUT = createEmptyInputFrame();

export function bufferSpecialInputs(
  world: World,
  inputs: readonly PlayerInputFrame[]
): void {
  for (let i = 0; i < world.players.length; i++) {
    const player = world.players[i]!;
    const input = inputs[i] ?? EMPTY_INPUT;
    if (player.combat.hitstopTicks === 0 && player.buffer.specialTicks > 0) {
      player.buffer.specialTicks -= 1;
    }
    if (input.specialPressed) {
      player.buffer.specialTicks = SPECIAL_BUFFER_TICKS;
    }
  }
}

export function stepPrePhysicsSpecialStates(
  world: World,
  inputs: readonly PlayerInputFrame[]
): void {
  for (let i = 0; i < world.players.length; i++) {
    const player = world.players[i]!;
    const opponent = findNearestLivingEnemy(world.players, player, world.friendlyFire);
    const input = inputs[i] ?? EMPTY_INPUT;

    if (player.currentAction === 'ko' || player.eliminated) {
      continue;
    }

    const combat = player.combat;
    if (combat.hitstopTicks > 0) {
      continue;
    }

    if (combat.specialCooldownTicks > 0) {
      combat.specialCooldownTicks -= 1;
    }
    if (combat.reflectActiveTicks > 0) {
      combat.reflectActiveTicks -= 1;
    }
    if (combat.castFlashTicks > 0) {
      combat.castFlashTicks -= 1;
    }

    if (combat.activeSpecial) {
      if (combat.hitstunTicks > 0 || combat.dodgeTicksRemaining > 0) {
        combat.activeSpecial = null;
      } else {
        advanceActiveSpecial(world, player);
        continue;
      }
    }

    // Strict anti-spam gate: discard buffered special presses while on cooldown
    if (combat.specialCooldownTicks > 0) {
      player.buffer.specialTicks = 0;
      continue;
    }

    const canStartSpecial =
      player.buffer.specialTicks > 0 &&
      combat.hitstunTicks === 0 &&
      combat.landingLagTicks === 0 &&
      combat.dodgeTicksRemaining === 0 &&
      combat.activeAttack === null &&
      player.physics.grabbedLedgeId === null &&
      player.physics.ledgeTrumpStunTicks === 0;

    if (!canStartSpecial) {
      continue;
    }

    const spec = player.profile.special.projectile;
    if (spec && countActiveProjectilesForPlayer(world, player.id) >= spec.maxActivePerPlayer) {
      continue;
    }

    startPlayerSpecial(world, player, opponent, input);
  }
}

function startPlayerSpecial(
  world: World,
  player: PlayerRuntime,
  opponent: PlayerRuntime | null,
  input: PlayerInputFrame
): void {
  const moveAxis = (input.right ? 1 : 0) - (input.left ? 1 : 0);
  if (moveAxis !== 0) {
    player.physics.facing = moveAxis > 0 ? 1 : -1;
  } else if (opponent) {
    const dx = opponent.physics.position.x - player.physics.position.x;
    if (Math.abs(dx) > 2) {
      player.physics.facing = dx >= 0 ? 1 : -1;
    }
  }

  const aimY: -1 | 0 | 1 = input.up && !input.down ? -1 : input.down && !input.up ? 1 : 0;
  const special = player.profile.special;

  player.combat.activeSpecial = {
    instanceId: world.allocateAttackInstanceId(),
    tickInMove: 0,
    facing: player.physics.facing,
    aimY,
    fired: false,
  };
  player.combat.specialCooldownTicks = special.cooldownTicks;
  player.combat.castFlashTicks = Math.max(4, special.startupTicks);
  player.combat.respawnPlatformTicks = 0;
  player.buffer.specialTicks = 0;

  if (special.reflectsProjectiles) {
    player.combat.reflectActiveTicks = special.startupTicks + special.activeTicks;
  }

  const sfx = special.projectile?.sfx ?? 'special_burst';
  world.emitEvent({
    type: 'special_started',
    tick: world.tick,
    playerId: player.id,
    specialId: special.id,
    position: { x: player.physics.position.x, y: player.physics.position.y },
    facing: player.physics.facing,
    sfx,
  });
}

function advanceActiveSpecial(world: World, player: PlayerRuntime): void {
  const active = player.combat.activeSpecial;
  if (!active) return;

  const special = player.profile.special;
  active.tickInMove += 1;

  if (!active.fired && active.tickInMove >= special.startupTicks) {
    active.fired = true;
    executeSpecialPayload(world, player, active.facing, active.aimY);
  }

  if (
    (special.behavior === 'dash_attack' || special.behavior === 'shield_dash') &&
    active.tickInMove >= special.startupTicks &&
    active.tickInMove < special.startupTicks + special.activeTicks
  ) {
    player.physics.velocity.x = active.facing * (special.dashSpeedX ?? 580);
    if (special.dashSpeedY !== undefined && active.tickInMove === special.startupTicks) {
      player.physics.velocity.y = special.dashSpeedY;
      player.physics.grounded = false;
    }
  }

  if (special.behavior === 'leap_slam') {
    const slamTick = special.startupTicks + Math.floor(special.activeTicks * 0.45);
    if (active.tickInMove === slamTick && !player.physics.grounded) {
      player.physics.velocity.y = 780;
      player.physics.velocity.x = active.facing * 140;
    }
  }

  const totalTicks = special.startupTicks + special.activeTicks + special.recoveryTicks;
  if (active.tickInMove >= totalTicks || active.tickInMove > 48) {
    player.combat.activeSpecial = null;
  }
}

function executeSpecialPayload(
  world: World,
  player: PlayerRuntime,
  facing: FacingDirection,
  aimY: -1 | 0 | 1
): void {
  const special = player.profile.special;

  if (special.behavior === 'projectile' && special.projectile) {
    spawnSpecialProjectiles(world, player, special, special.projectile, aimY);
    return;
  }

  if (special.behavior === 'leap_slam') {
    player.physics.velocity.x = facing * (special.dashSpeedX ?? 260);
    player.physics.velocity.y = special.dashSpeedY ?? -520;
    player.physics.grounded = false;
    player.physics.groundedPlatformId = null;
    return;
  }

  if (special.behavior === 'blink_strike') {
    const blink = special.blinkDistance ?? 190;
    const bounds = world.arena.cameraBounds;
    const enemy = findNearestLivingEnemy(world.players, player, world.friendlyFire);
    let targetX = player.physics.position.x + facing * blink;
    let targetY = player.physics.position.y;

    if (enemy) {
      const dist = Math.hypot(
        enemy.physics.position.x - player.physics.position.x,
        enemy.physics.position.y - player.physics.position.y
      );
      if (dist <= 340) {
        const behindDir = enemy.physics.position.x >= player.physics.position.x ? 1 : -1;
        targetX = enemy.physics.position.x + behindDir * 36;
        targetY = enemy.physics.position.y;
        player.physics.facing = (-behindDir) as FacingDirection;
        if (player.combat.activeSpecial) {
          player.combat.activeSpecial.facing = player.physics.facing;
        }
      }
    }

    const clampedX = Math.max(bounds.left + 32, Math.min(bounds.right - 32, targetX));
    player.physics.previousPosition.x = clampedX;
    player.physics.position.x = clampedX;
    player.physics.previousPosition.y = targetY;
    player.physics.position.y = targetY;
    player.physics.velocity.x = player.physics.facing * 200;
    player.combat.invulnerabilityTicks = Math.max(player.combat.invulnerabilityTicks, 10);
  }
}

export function evaluateActiveSpecialHitbox(
  player: PlayerRuntime
): { instanceId: number; current: AABB; previous: AABB; facing: FacingDirection } | null {
  const active = player.combat.activeSpecial;
  const special = player.profile.special;
  if (!active || special.behavior === 'projectile' || !special.hitboxOffset || !special.hitboxSize) {
    return null;
  }

  const inActiveWindow =
    active.tickInMove >= special.startupTicks &&
    active.tickInMove < special.startupTicks + special.activeTicks;
  if (!inActiveWindow) {
    return null;
  }

  const buildAt = (origin: Vector2): AABB => ({
    x: origin.x + special.hitboxOffset!.x * active.facing - special.hitboxSize!.width * 0.5,
    y: origin.y + special.hitboxOffset!.y - special.hitboxSize!.height * 0.5,
    width: special.hitboxSize!.width,
    height: special.hitboxSize!.height,
  });

  return {
    instanceId: active.instanceId,
    current: buildAt(player.physics.position),
    previous: buildAt(player.physics.previousPosition),
    facing: active.facing,
  };
}

export function resolveMeleeSpecialHits(world: World): void {
  for (const attacker of world.players) {
    if (attacker.currentAction === 'ko' || attacker.combat.hitstopTicks > 0) continue;
    const hitbox = evaluateActiveSpecialHitbox(attacker);
    if (!hitbox) continue;

    for (const target of world.players) {
      if (
        attacker.id === target.id ||
        target.currentAction === 'ko' ||
        !canTeamDamageTeam(attacker.team, target.team, world.friendlyFire)
      ) {
        continue;
      }

      const hurt = evaluatePlayerHurtbox(target);
      if (hurt.invulnerable) continue;

      const hitSet = world.hitRegistry.get(hitbox.instanceId);
      if (hitSet?.has(target.id)) continue;

      const hitDetected =
        sweptAABBIntersects(hitbox.previous, hitbox.current, hurt.current) ||
        sweptAABBIntersects(hurt.previous, hurt.current, hitbox.current);
      if (!hitDetected) continue;

      let setRef = world.hitRegistry.get(hitbox.instanceId);
      if (!setRef) {
        setRef = new Set<PlayerSlot>();
        world.hitRegistry.set(hitbox.instanceId, setRef);
      }
      setRef.add(target.id);

      const special = attacker.profile.special;
      const outgoing = computePassiveOutgoingModifiers(attacker, target);
      const incoming = computePassiveIncomingModifiers(
        target,
        special.damage,
        target.physics.grounded
      );
      const effectiveDamage = Math.max(
        1,
        Math.round(special.damage * outgoing.damageMultiplier * incoming.damageMultiplier)
      );
      const newDamage = applyPercentageDamage(target.combat.damage, effectiveDamage);
      target.combat.damage = newDamage;
      target.lastHitById = attacker.id;
      target.lastHitByTicksRemaining = KO_ATTRIBUTION_WINDOW_TICKS;
      target.lastHazardCause = null;
      attacker.stats.damageDealt += effectiveDamage;

      const launchSpeed =
        calculateLaunchSpeed(
          special.baseKB,
          newDamage,
          special.kbScaling,
          target.profile.weight,
          effectiveDamage
        ) *
        outgoing.kbMultiplier *
        incoming.kbMultiplier;
      const rawLaunchVector = calculateLaunchVector(launchSpeed, special.launchAngle, hitbox.facing);
      const launchVector = {
        x: rawLaunchVector.x * incoming.horizontalKbMultiplier,
        y: rawLaunchVector.y,
      };
      const rawHitstunTicks = Math.max(
        1,
        Math.round(calculateHitstunTicks(launchSpeed) * incoming.hitstunMultiplier)
      );
      const reactive = applyPassiveReactiveHit(target, launchVector, rawHitstunTicks);
      const finalLaunchVector = reactive.launchVector;
      const hitstunTicks = reactive.hitstunTicks;

      target.physics.velocity.x = finalLaunchVector.x;
      target.physics.velocity.y = finalLaunchVector.y;
      target.physics.grounded = false;
      target.physics.groundedPlatformId = null;
      target.physics.grabbedLedgeId = null;
      target.physics.wallSliding = false;
      target.physics.fastFalling = false;

      target.combat.lastLaunchVector = finalLaunchVector;
      target.combat.hitstunTicks = hitstunTicks;
      target.combat.totalHitstunTicks = hitstunTicks;
      target.combat.diWindowTicks = Math.min(DI_WINDOW_TICKS, hitstunTicks);
      target.combat.activeAttack = null;
      target.combat.activeSpecial = null;
      target.combat.dodgeTicksRemaining = 0;
      target.combat.respawnPlatformTicks = 0;
      target.combat.landingLagTicks = 0;
      target.combat.hurtFlashTicks = RESPAWN_CONFIG.HURT_FLASH_TICKS;

      onPassiveHitConfirmed(attacker, world);

      const appliedHitstop = applyCompetitiveHitstop(
        world,
        attacker,
        target,
        special.hitstopTicks,
        launchSpeed,
        true
      );

      world.emitEvent({
        type: 'hit_landed',
        tick: world.tick,
        attackerId: attacker.id,
        targetId: target.id,
        attackId: 'special',
        damageDealt: effectiveDamage,
        resultingDamage: newDamage,
        launchSpeed,
        launchVector,
        hitstopTicks: appliedHitstop,
        contactPoint: {
          x: (hitbox.current.x + hitbox.current.width * 0.5 + hurt.current.x + hurt.current.width * 0.5) * 0.5,
          y: (hitbox.current.y + hitbox.current.height * 0.5 + hurt.current.y + hurt.current.height * 0.5) * 0.5,
        },
      });
    }
  }
}
