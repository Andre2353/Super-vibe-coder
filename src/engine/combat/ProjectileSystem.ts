import {
  HITSTOP_CONFIG,
  KO_ATTRIBUTION_WINDOW_TICKS,
  RESPAWN_CONFIG,
} from '../config/CombatConfig';
import { canTeamDamageTeam } from '../core/TeamConfig';
import type { World } from '../core/World';
import {
  getPlayerCenter,
  intersectsAABB,
  isOutsideBlastZone,
} from '../physics/CollisionSystem';
import {
  applyCompetitiveHitstop,
  calculateHitstunTicks,
  calculateLaunchSpeed,
  calculateLaunchVector,
  DI_WINDOW_TICKS,
} from '../physics/KnockbackSystem';
import type {
  AABB,
  PlayerRuntime,
  PlayerSlot,
  ProjectileRuntime,
  ProjectileSpec,
  SpecialMoveDefinition,
  Vector2,
} from '../types';
import { applyPercentageDamage } from './DamageSystem';
import { evaluatePlayerActiveHitbox } from './HitboxSystem';
import { evaluatePlayerHurtbox } from './HurtboxSystem';
import {
  applyPassiveReactiveHit,
  computePassiveIncomingModifiers,
  computePassiveOutgoingModifiers,
  onPassiveHitConfirmed,
} from './PassiveSystem';

export const REFLECT_SPEED_MULTIPLIER = 1.25;
export const DEFAULT_AIM_TILT_DEG = 22;
export const MAX_GLOBAL_PROJECTILES = 18;

export function getProjectileAABB(proj: ProjectileRuntime): AABB {
  return {
    x: proj.position.x - proj.width * 0.5,
    y: proj.position.y - proj.height * 0.5,
    width: proj.width,
    height: proj.height,
  };
}

export function countActiveProjectilesForPlayer(world: World, ownerId: PlayerSlot): number {
  let count = 0;
  for (const p of world.projectiles) {
    if (p.active && p.ownerId === ownerId) {
      count += 1;
    }
  }
  return count;
}

/**
 * Liang-Barsky swept segment vs AABB intersection test.
 * Guarantees fast projectiles never tunnel through hurtboxes between 60Hz ticks.
 */
export function segmentIntersectsAABB(p0: Vector2, p1: Vector2, box: AABB): boolean {
  const dx = p1.x - p0.x;
  const dy = p1.y - p0.y;
  let tMin = 0;
  let tMax = 1;

  const clip = (p: number, q: number): boolean => {
    if (Math.abs(p) < 1e-8) {
      return q >= 0;
    }
    const r = q / p;
    if (p < 0) {
      if (r > tMax) return false;
      if (r > tMin) tMin = r;
    } else {
      if (r < tMin) return false;
      if (r < tMax) tMax = r;
    }
    return true;
  };

  if (!clip(-dx, p0.x - box.x)) return false;
  if (!clip(dx, box.x + box.width - p0.x)) return false;
  if (!clip(-dy, p0.y - box.y)) return false;
  if (!clip(dy, box.y + box.height - p0.y)) return false;

  return tMin <= tMax;
}

export function spawnSpecialProjectiles(
  world: World,
  player: PlayerRuntime,
  special: SpecialMoveDefinition,
  spec: ProjectileSpec,
  aimY: -1 | 0 | 1
): boolean {
  const currentActive = countActiveProjectilesForPlayer(world, player.id);
  const globalActive = world.projectiles.reduce((acc, p) => (p.active ? acc + 1 : acc), 0);
  if (currentActive >= spec.maxActivePerPlayer || globalActive >= MAX_GLOBAL_PROJECTILES) {
    return false;
  }

  const facing = player.combat.activeSpecial?.facing ?? player.physics.facing;
  const slotsAvailable = Math.min(
    Math.max(1, spec.maxActivePerPlayer - currentActive),
    Math.max(1, MAX_GLOBAL_PROJECTILES - globalActive)
  );
  const spawnCount = Math.min(spec.count, slotsAvailable);

  const tiltDeg = aimY * (spec.aimTiltDeg || DEFAULT_AIM_TILT_DEG);
  const baseAngleRad =
    facing === 1
      ? (tiltDeg * Math.PI) / 180
      : Math.PI - (tiltDeg * Math.PI) / 180;

  const spawnOrigin: Vector2 =
    spec.archetype === 'zone'
      ? resolveZoneSpawnPosition(world, player, facing, aimY)
      : {
          x: player.physics.position.x + facing * 34,
          y: player.physics.position.y - 44 + aimY * 6,
        };

  for (let i = 0; i < spawnCount; i++) {
    const spreadOffset =
      spawnCount > 1
        ? ((i / (spawnCount - 1)) - 0.5) * 2 * ((spec.spreadDeg * Math.PI) / 180)
        : 0;
    const angle = baseAngleRad + spreadOffset;
    const vx = spec.archetype === 'zone' ? 0 : Math.cos(angle) * spec.speed;
    const vy = spec.archetype === 'zone' ? 0 : Math.sin(angle) * spec.speed;

    const proj: ProjectileRuntime = {
      id: world.allocateProjectileId(),
      ownerId: player.id,
      ownerTeam: player.team,
      archetype: spec.archetype,
      shape: spec.shape,
      position: { x: spawnOrigin.x, y: spawnOrigin.y },
      previousPosition: { x: spawnOrigin.x, y: spawnOrigin.y },
      velocity: { x: vx, y: vy },
      width: spec.width,
      height: spec.height,
      damage: special.damage,
      baseKB: special.baseKB,
      kbScaling: special.kbScaling,
      launchAngle: special.launchAngle,
      hitstopTicks: special.hitstopTicks,
      gravity: spec.gravity,
      turnRate: spec.turnRate,
      lifeTicks: spec.lifeTicks,
      maxLifeTicks: spec.lifeTicks,
      clashable: spec.clashable,
      pierce: spec.pierce ?? false,
      tickInterval: spec.tickInterval ?? 18,
      zoneTickCounter: 0,
      reflected: false,
      color: spec.color,
      coreColor: spec.coreColor,
      hitTargets: [],
      active: true,
    };

    world.projectiles.push(proj);
    world.emitEvent({
      type: 'projectile_spawned',
      tick: world.tick,
      ownerId: player.id,
      projectileId: proj.id,
      position: { x: proj.position.x, y: proj.position.y },
      color: proj.color,
      sfx: spec.sfx,
    });
  }

  return true;
}

function resolveZoneSpawnPosition(
  world: World,
  player: PlayerRuntime,
  facing: -1 | 1,
  aimY: -1 | 0 | 1
): Vector2 {
  const distance = aimY === -1 ? 145 : aimY === 1 ? 75 : 115;
  const targetX = player.physics.position.x + facing * distance;
  let targetY = player.physics.position.y - 26;

  for (const plat of world.arena.platforms) {
    if (targetX >= plat.x && targetX <= plat.x + plat.width) {
      if (Math.abs(plat.y - player.physics.position.y) <= 130) {
        targetY = plat.y - 24;
        break;
      }
    }
  }
  return { x: targetX, y: targetY };
}

export function stepProjectiles(world: World, fixedDt: number): void {
  if (world.projectiles.length === 0) {
    return;
  }

  for (const proj of world.projectiles) {
    if (!proj.active) continue;

    proj.previousPosition.x = proj.position.x;
    proj.previousPosition.y = proj.position.y;
    proj.lifeTicks -= 1;

    if (proj.lifeTicks <= 0) {
      proj.active = false;
      world.emitEvent({
        type: 'projectile_expired',
        tick: world.tick,
        projectileId: proj.id,
        position: { x: proj.position.x, y: proj.position.y },
        color: proj.color,
      });
      continue;
    }

    if (proj.archetype === 'homing') {
      const homingTarget = findHomingTarget(world, proj);
      if (homingTarget) {
        steerHomingProjectile(proj, getPlayerCenter(homingTarget), fixedDt);
      }
    }

    if (proj.gravity !== 0) {
      proj.velocity.y += proj.gravity * fixedDt;
    }
    proj.position.x += proj.velocity.x * fixedDt;
    proj.position.y += proj.velocity.y * fixedDt;

    if (proj.archetype === 'zone') {
      proj.zoneTickCounter += 1;
      if (proj.zoneTickCounter >= proj.tickInterval) {
        proj.zoneTickCounter = 0;
        proj.hitTargets.length = 0;
      }
    }

    if (isOutsideBlastZone(proj.position, world.arena.blastZones)) {
      proj.active = false;
      continue;
    }

    if (proj.archetype !== 'zone' && hitsSolidPlatform(world, proj)) {
      proj.active = false;
      world.emitEvent({
        type: 'projectile_expired',
        tick: world.tick,
        projectileId: proj.id,
        position: { x: proj.position.x, y: proj.position.y },
        color: proj.color,
      });
      continue;
    }

    for (const target of world.players) {
      if (!proj.active) break;
      if (target.id === proj.ownerId || target.currentAction === 'ko' || target.eliminated) {
        continue;
      }

      const isEnemy = target.team !== proj.ownerTeam;
      const hurt = evaluatePlayerHurtbox(target);
      const expandedHurt: AABB = {
        x: hurt.current.x - proj.width * 0.5,
        y: hurt.current.y - proj.height * 0.5,
        width: hurt.current.width + proj.width,
        height: hurt.current.height + proj.height,
      };

      const hitsTarget = segmentIntersectsAABB(
        proj.previousPosition,
        proj.position,
        expandedHurt
      );

      if (hitsTarget && isEnemy && target.combat.reflectActiveTicks > 0 && proj.archetype !== 'zone') {
        proj.ownerId = target.id;
        proj.ownerTeam = target.team;
        proj.velocity.x = -proj.velocity.x * REFLECT_SPEED_MULTIPLIER;
        proj.velocity.y = -proj.velocity.y * REFLECT_SPEED_MULTIPLIER;
        proj.reflected = true;
        proj.lifeTicks = Math.max(proj.lifeTicks, Math.round(proj.maxLifeTicks * 0.75));
        proj.hitTargets.length = 0;
        world.emitEvent({
          type: 'projectile_reflected',
          tick: world.tick,
          projectileId: proj.id,
          newOwnerId: target.id,
          position: { x: proj.position.x, y: proj.position.y },
        });
        break;
      }

      if (!canTeamDamageTeam(proj.ownerTeam, target.team, world.friendlyFire)) {
        continue;
      }

      if (proj.clashable && isEnemy) {
        const oppHitbox = evaluatePlayerActiveHitbox(target);
        if (oppHitbox && intersectsAABB(getProjectileAABB(proj), oppHitbox.current)) {
          proj.active = false;
          world.emitEvent({
            type: 'projectile_clashed',
            tick: world.tick,
            projectileId: proj.id,
            position: { x: proj.position.x, y: proj.position.y },
            color: proj.color,
          });
          break;
        }
      }

      if (!hitsTarget || hurt.invulnerable || proj.hitTargets.includes(target.id)) {
        continue;
      }

      proj.hitTargets.push(target.id);
      const owner = world.getPlayerById(proj.ownerId);
      const travelDist = owner
        ? Math.hypot(
            target.physics.position.x - owner.physics.position.x,
            target.physics.position.y - owner.physics.position.y
          )
        : 0;
      const outgoing = computePassiveOutgoingModifiers(owner, target, travelDist);
      const incoming = computePassiveIncomingModifiers(
        target,
        proj.damage,
        target.physics.grounded
      );
      const effectiveDamage = Math.max(
        1,
        Math.round(proj.damage * outgoing.damageMultiplier * incoming.damageMultiplier)
      );
      const newDamage = applyPercentageDamage(target.combat.damage, effectiveDamage);
      target.combat.damage = newDamage;
      target.lastHitById = proj.ownerId;
      target.lastHitByTicksRemaining = KO_ATTRIBUTION_WINDOW_TICKS;
      target.lastHazardCause = null;
      if (owner) {
        owner.stats.damageDealt += effectiveDamage;
      }

      const facing =
        proj.velocity.x !== 0
          ? proj.velocity.x > 0
            ? 1
            : -1
          : target.physics.facing === 1
            ? -1
            : 1;
      const launchSpeed =
        calculateLaunchSpeed(
          proj.baseKB,
          newDamage,
          proj.kbScaling,
          target.profile.weight,
          effectiveDamage
        ) *
        outgoing.kbMultiplier *
        incoming.kbMultiplier;
      const rawLaunchVector = calculateLaunchVector(launchSpeed, proj.launchAngle, facing);
      const launchVector = {
        x: rawLaunchVector.x * incoming.horizontalKbMultiplier,
        y: rawLaunchVector.y,
      };
      const rawHitstunTicks = Math.max(
        1,
        Math.round(calculateHitstunTicks(launchSpeed) * incoming.hitstunMultiplier)
      );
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

      onPassiveHitConfirmed(owner, world);

      const baseProjHitstop =
        world.players.length > 2
          ? Math.min(HITSTOP_CONFIG.TEAM_PROJECTILE_MAX_HITSTOP_TICKS, proj.hitstopTicks)
          : proj.hitstopTicks;

      const appliedHitstop = applyCompetitiveHitstop(
        world,
        undefined,
        target,
        baseProjHitstop,
        launchSpeed,
        true
      );

      world.emitEvent({
        type: 'hit_landed',
        tick: world.tick,
        attackerId: proj.ownerId,
        targetId: target.id,
        attackId: 'projectile',
        damageDealt: effectiveDamage,
        resultingDamage: newDamage,
        launchSpeed,
        launchVector,
        hitstopTicks: appliedHitstop,
        contactPoint: { x: proj.position.x, y: proj.position.y },
      });

      if (!proj.pierce && proj.archetype !== 'zone') {
        proj.active = false;
      }
    }
  }

  world.projectiles = world.projectiles.filter((p) => p.active);
}

function findHomingTarget(world: World, proj: ProjectileRuntime): PlayerRuntime | null {
  let best: PlayerRuntime | null = null;
  let bestDistSq = Number.POSITIVE_INFINITY;
  for (const candidate of world.players) {
    if (candidate.id === proj.ownerId || candidate.currentAction === 'ko' || candidate.eliminated) {
      continue;
    }
    if (candidate.team === proj.ownerTeam) {
      continue;
    }
    const dx = candidate.physics.position.x - proj.position.x;
    const dy = candidate.physics.position.y - 40 - proj.position.y;
    const d2 = dx * dx + dy * dy;
    if (d2 < bestDistSq) {
      bestDistSq = d2;
      best = candidate;
    }
  }
  return best;
}

function steerHomingProjectile(proj: ProjectileRuntime, target: Vector2, fixedDt: number): void {
  const speed = Math.hypot(proj.velocity.x, proj.velocity.y);
  if (speed < 1e-3 || proj.turnRate <= 0) {
    return;
  }
  const currentAngle = Math.atan2(proj.velocity.y, proj.velocity.x);
  const desiredAngle = Math.atan2(target.y - proj.position.y, target.x - proj.position.x);
  let diff = desiredAngle - currentAngle;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;

  const maxStep = proj.turnRate * fixedDt;
  const clamped = Math.max(-maxStep, Math.min(maxStep, diff));
  const nextAngle = currentAngle + clamped;
  proj.velocity.x = Math.cos(nextAngle) * speed;
  proj.velocity.y = Math.sin(nextAngle) * speed;
}

function hitsSolidPlatform(world: World, proj: ProjectileRuntime): boolean {
  const box = getProjectileAABB(proj);
  for (const plat of world.arena.platforms) {
    if (plat.kind !== 'solid') continue;
    const platBox: AABB = { x: plat.x, y: plat.y, width: plat.width, height: plat.height };
    if (intersectsAABB(box, platBox)) {
      return true;
    }
  }
  return false;
}
