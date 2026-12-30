import { getActiveArenaBuff } from '../arena/DynamicArenaSystem';
import {
  INPUT_BUFFER_CONFIG,
  KO_ATTRIBUTION_WINDOW_TICKS,
  RESPAWN_CONFIG,
  SAMURAI_BALANCE_CONFIG,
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
  applyPassiveReactiveHit,
  computePassiveIncomingModifiers,
  computePassiveOutgoingModifiers,
  onPassiveDodgeStarted,
  onPassiveHitConfirmed,
} from './PassiveSystem';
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

export const INPUT_BUFFER_WINDOW_TICKS = INPUT_BUFFER_CONFIG.BUFFER_WINDOW_TICKS;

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

    // Do not decay buffered actions while frozen in local pair hitstop
    if (player.combat.hitstopTicks === 0) {
      if (buf.jumpTicks > 0) buf.jumpTicks -= 1;
      if (buf.attackTicks > 0) buf.attackTicks -= 1;
      if (buf.dodgeTicks > 0) buf.dodgeTicks -= 1;
    }

    if (input.jumpPressed) {
      buf.jumpTicks = INPUT_BUFFER_WINDOW_TICKS;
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

    if (player.currentAction === 'ko' || player.eliminated) {
      continue;
    }

    const combat = player.combat;

    // Local Pair Hitstop freezes combat timers only for the involved fighters
    if (combat.hitstopTicks > 0) {
      continue;
    }

    const isSamurai = player.characterId === SAMURAI_BALANCE_CONFIG.CHARACTER_ID;

    if (combat.invulnerabilityTicks > 0) {
      combat.invulnerabilityTicks -= 1;
    }
    if (player.lastHitByTicksRemaining > 0) {
      player.lastHitByTicksRemaining -= 1;
      if (player.lastHitByTicksRemaining === 0) {
        player.lastHitById = null;
      }
    }
    if (combat.hurtFlashTicks > 0) {
      combat.hurtFlashTicks -= 1;
    }
    if (combat.dodgeCooldownTicks > 0) {
      combat.dodgeCooldownTicks -= 1;
    }
    if (combat.landingLagTicks > 0) {
      combat.landingLagTicks -= 1;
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
      combat.activeAttack = null;

      // Samurai fluidity advantage: early actionable exit out of dodge tail into attack or jump
      const canSamuraiEarlyExit =
        isSamurai &&
        !inDodgeIframes &&
        combat.dodgeTicksRemaining <= SAMURAI_BALANCE_CONFIG.POST_DODGE_ACTIONABLE_EARLY_TICKS &&
        (player.buffer.attackTicks > 0 || player.buffer.jumpTicks > 0);

      if (canSamuraiEarlyExit) {
        combat.dodgeTicksRemaining = 0;
      } else {
        continue;
      }
    }

    if (combat.activeAttack) {
      combat.activeAttack.tickInMove += 1;
      const def = player.profile.attacks[combat.activeAttack.attackId];
      const totalTicks = getAttackTotalTicks(def);

      const baseCancelTick =
        def.startupTicks +
        def.activeTicks +
        Math.ceil(
          def.recoveryTicks *
            (isSamurai
              ? SAMURAI_BALANCE_CONFIG.SAMURAI_RECOVERY_CANCEL_RATIO
              : SAMURAI_BALANCE_CONFIG.DEFAULT_RECOVERY_DODGE_CANCEL_RATIO)
        );
      const earlyHitBonus =
        combat.activeAttack.hitConfirmed
          ? def.onHitCancelEarlyTicks ??
            (isSamurai ? SAMURAI_BALANCE_CONFIG.ON_HIT_CANCEL_EARLY_TICKS : 0)
          : 0;
      const cancelUnlockTick = Math.max(
        def.startupTicks + def.activeTicks,
        baseCancelTick - earlyHitBonus
      );
      const inCancelWindow = combat.activeAttack.tickInMove >= cancelUnlockTick;

      if (combat.activeAttack.tickInMove >= totalTicks || combat.activeAttack.tickInMove > 45) {
        combat.activeAttack = null;
      } else if (inCancelWindow && player.buffer.dodgeTicks > 0 && combat.dodgeCooldownTicks === 0) {
        combat.activeAttack = null;
        startPlayerDodge(world, player, input);
        continue;
      } else if (
        isSamurai &&
        combat.activeAttack.hitConfirmed &&
        inCancelWindow &&
        (player.buffer.jumpTicks > 0 || input.left || input.right)
      ) {
        // Samurai Iai Dash/Jump Cancel on confirmed hit
        combat.activeAttack = null;
      } else {
        continue;
      }
    }

    if (
      combat.hitstunTicks > 0 ||
      combat.landingLagTicks > 0 ||
      combat.activeSpecial !== null ||
      player.physics.grabbedLedgeId !== null ||
      player.physics.ledgeTrumpStunTicks > 0
    ) {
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

  let dirX: number;
  let dirY: number;

  if (player.physics.grounded) {
    dirX = moveX !== 0 ? moveX : player.physics.facing;
    dirY = 0;
  } else if (moveX !== 0 || moveY !== 0) {
    // 8-way normalized directional air-dodge
    const norm = Math.hypot(moveX, moveY);
    dirX = moveX / norm;
    dirY = moveY / norm;
  } else {
    dirX = player.physics.facing * 0.65;
    dirY = 0;
  }

  if (moveX !== 0) {
    player.physics.facing = moveX > 0 ? 1 : -1;
  }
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
  onPassiveDodgeStarted(player);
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
    hitConfirmed: false,
    impulseApplied: false,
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
      attacker.combat.hitstopTicks > 0 ||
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

  for (const hit of pendingHits) {
    const { attacker, target, hitbox, contactPoint } = hit;
    let hitSet = world.hitRegistry.get(hitbox.instanceId);
    if (!hitSet) {
      hitSet = new Set<PlayerSlot>();
      world.hitRegistry.set(hitbox.instanceId, hitSet);
    }
    hitSet.add(target.id);

    if (attacker.combat.activeAttack) {
      attacker.combat.activeAttack.hitConfirmed = true;
    }

    const outgoing = computePassiveOutgoingModifiers(attacker, target);
    const incoming = computePassiveIncomingModifiers(
      target,
      hitbox.attack.damage,
      target.physics.grounded
    );
    const atkBuff = getActiveArenaBuff(world, attacker.slotId);
    const defBuff = getActiveArenaBuff(world, target.slotId);
    const buffDmgMult = atkBuff?.kind === 'slag_core' ? 1.14 : 1;
    const buffKbMult = atkBuff?.kind === 'solar_relic' ? 1.1 : 1;
    const defHkbMult = defBuff?.kind === 'void_anchor' ? 0.78 : 1;

    const effectiveDamage = Math.max(
      1,
      Math.round(
        hitbox.attack.damage *
          outgoing.damageMultiplier *
          incoming.damageMultiplier *
          buffDmgMult
      )
    );
    const newDamage = applyPercentageDamage(target.combat.damage, effectiveDamage);
    target.combat.damage = newDamage;
    target.lastHitById = attacker.id;
    target.lastHitByTicksRemaining = KO_ATTRIBUTION_WINDOW_TICKS;
    target.lastHazardCause = null;
    attacker.stats.damageDealt += effectiveDamage;

    const launchSpeed =
      calculateLaunchSpeed(
        hitbox.attack.baseKB,
        newDamage,
        hitbox.attack.kbScaling,
        target.profile.weight,
        effectiveDamage
      ) *
      outgoing.kbMultiplier *
      incoming.kbMultiplier *
      buffKbMult;
    const rawLaunchVector = calculateLaunchVector(
      launchSpeed,
      hitbox.attack.launchAngle,
      hitbox.facing
    );
    // Santuário das Ruínas glyph polarity shifts horizontal launch slightly in central zone
    const polarityShift =
      world.dynamicArena.enabled &&
      world.arena.id === 'santuario_das_ruinas' &&
      world.dynamicArena.phase === 'active' &&
      Math.abs(target.physics.position.x - 800) < 180
        ? world.dynamicArena.glyphPolaritySign * 42
        : 0;
    const launchVector = {
      x: rawLaunchVector.x * incoming.horizontalKbMultiplier * defHkbMult + polarityShift,
      y: rawLaunchVector.y,
    };
    const rawHitstunTicks = incoming.ignoreHitstun
      ? 0
      : Math.max(1, Math.round(calculateHitstunTicks(launchSpeed) * incoming.hitstunMultiplier));
    const reactive = incoming.ignoreHitstun
      ? { launchVector, hitstunTicks: 0 }
      : applyPassiveReactiveHit(target, launchVector, rawHitstunTicks);
    const finalLaunchVector = reactive.launchVector;
    const hitstunTicks = reactive.hitstunTicks;

    if (!incoming.ignoreHitstun) {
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
    }
    target.combat.respawnPlatformTicks = 0;
    target.combat.landingLagTicks = 0;
    target.combat.hurtFlashTicks = RESPAWN_CONFIG.HURT_FLASH_TICKS;

    onPassiveHitConfirmed(attacker, world);

    const isHeavyFinisher =
      hitbox.attack.id === 'ground_heavy' || hitbox.attack.id === 'air_heavy';
    const appliedHitstop = applyCompetitiveHitstop(
      world,
      attacker,
      target,
      hitbox.attack.hitstopTicks,
      launchSpeed,
      isHeavyFinisher
    );

    world.emitEvent({
      type: 'hit_landed',
      tick: world.tick,
      attackerId: attacker.id,
      targetId: target.id,
      attackId: hitbox.attack.id,
      damageDealt: effectiveDamage,
      resultingDamage: newDamage,
      launchSpeed,
      launchVector,
      hitstopTicks: appliedHitstop,
      contactPoint,
    });
  }

  resolveBlastZonesAndMatchOutcome(world);
  syncPlayerActionAndSpriteStates(world);
}
