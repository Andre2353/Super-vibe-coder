import type { World } from '../core/World';
import {
  getPlayerCenter,
  intersectsAABB,
  isOutsideBlastZone,
} from '../physics/CollisionSystem';
import {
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

export const REFLECT_SPEED_MULTIPLIER = 1.25;
export const DEFAULT_AIM_TILT_DEG = 22;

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
  if (currentActive >= spec.maxActivePerPlayer) {
    return false;
  }

  const facing = player.combat.activeSpecial?.facing ?? player.physics.facing;
  const slotsAvailable = Math.max(1, spec.maxActivePerPlayer - currentActive);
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

  // Snap zone onto nearest platform surface beneath targetX when possible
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

  let maxHitstop = 0;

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

    const opponent = world.players[proj.ownerId === 1 ? 1 : 0];

    // 1. Homing soft turn toward live opponent center
    if (proj.archetype === 'homing' && opponent.currentAction !== 'ko') {
      steerHomingProjectile(proj, getPlayerCenter(opponent), fixedDt);
    }

    // 2. Ballistic gravity & integration
    if (proj.gravity !== 0) {
      proj.velocity.y += proj.gravity * fixedDt;
    }
    proj.position.x += proj.velocity.x * fixedDt;
    proj.position.y += proj.velocity.y * fixedDt;

    // 3. Zone periodic multi-hit reset
    if (proj.archetype === 'zone') {
      proj.zoneTickCounter += 1;
      if (proj.zoneTickCounter >= proj.tickInterval) {
        proj.zoneTickCounter = 0;
        proj.hitTargets.length = 0;
      }
    }

    // 4. Blast zone or solid platform impact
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

    // 5. Opponent interactions: Shield Reflect -> Melee Clash -> Swept Hurtbox Hit
    if (opponent.currentAction === 'ko') {
      continue;
    }

    const hurt = evaluatePlayerHurtbox(opponent);
    const expandedHurt: AABB = {
      x: hurt.current.x - proj.width * 0.5,
      y: hurt.current.y - proj.height * 0.5,
      width: hurt.current.width + proj.width,
      height: hurt.current.height + proj.height,
    };

    const hitsOpponent = segmentIntersectsAABB(
      proj.previousPosition,
      proj.position,
      expandedHurt
    );

    // 5a. Shield Reflection (e.g., Cavalheiro Avanço de Escudo)
    if (hitsOpponent && opponent.combat.reflectActiveTicks > 0 && proj.archetype !== 'zone') {
      proj.ownerId = opponent.id;
      proj.velocity.x = -proj.velocity.x * REFLECT_SPEED_MULTIPLIER;
      proj.velocity.y = -proj.velocity.y * REFLECT_SPEED_MULTIPLIER;
      proj.reflected = true;
      proj.lifeTicks = Math.max(proj.lifeTicks, Math.round(proj.maxLifeTicks * 0.75));
      proj.hitTargets.length = 0;
      world.emitEvent({
        type: 'projectile_reflected',
        tick: world.tick,
        projectileId: proj.id,
        newOwnerId: opponent.id,
        position: { x: proj.position.x, y: proj.position.y },
      });
      continue;
    }

    // 5b. Melee Clash (light clashable projectiles destroyed by opponent melee hitbox)
    if (proj.clashable) {
      const oppHitbox = evaluatePlayerActiveHitbox(opponent);
      if (oppHitbox && intersectsAABB(getProjectileAABB(proj), oppHitbox.current)) {
        proj.active = false;
        world.emitEvent({
          type: 'projectile_clashed',
          tick: world.tick,
          projectileId: proj.id,
          position: { x: proj.position.x, y: proj.position.y },
          color: proj.color,
        });
        continue;
      }
    }

    // 5c. Hurtbox Hit Resolution (Swept anti-tunneling)
    if (!hitsOpponent || hurt.invulnerable || proj.hitTargets.includes(opponent.id)) {
      continue;
    }

    proj.hitTargets.push(opponent.id);
    const newDamage = applyPercentageDamage(opponent.combat.damage, proj.damage);
    opponent.combat.damage = newDamage;

    const facing = proj.velocity.x !== 0 ? (proj.velocity.x > 0 ? 1 : -1) : opponent.physics.facing === 1 ? -1 : 1;
    const launchSpeed = calculateLaunchSpeed(
      proj.baseKB,
      newDamage,
      proj.kbScaling,
      opponent.profile.weight
    );
    const launchVector = calculateLaunchVector(launchSpeed, proj.launchAngle, facing);
    const hitstunTicks = calculateHitstunTicks(launchSpeed);

    opponent.physics.velocity.x = launchVector.x;
    opponent.physics.velocity.y = launchVector.y;
    opponent.physics.grounded = false;
    opponent.physics.groundedPlatformId = null;
    opponent.physics.fastFalling = false;

    opponent.combat.lastLaunchVector = launchVector;
    opponent.combat.hitstunTicks = hitstunTicks;
    opponent.combat.totalHitstunTicks = hitstunTicks;
    opponent.combat.diWindowTicks = Math.min(DI_WINDOW_TICKS, hitstunTicks);
    opponent.combat.activeAttack = null;
    opponent.combat.activeSpecial = null;
    opponent.combat.dodgeTicksRemaining = 0;
    opponent.combat.respawnPlatformTicks = 0;
    opponent.combat.hurtFlashTicks = 8;

    maxHitstop = Math.max(maxHitstop, proj.hitstopTicks);

    world.emitEvent({
      type: 'hit_landed',
      tick: world.tick,
      attackerId: proj.ownerId,
      targetId: opponent.id,
      attackId: 'projectile',
      damageDealt: proj.damage,
      resultingDamage: newDamage,
      launchSpeed,
      launchVector,
      hitstopTicks: proj.hitstopTicks,
      contactPoint: { x: proj.position.x, y: proj.position.y },
    });

    if (!proj.pierce && proj.archetype !== 'zone') {
      proj.active = false;
    }
  }

  if (maxHitstop > 0) {
    world.hitstopTicksRemaining = Math.max(world.hitstopTicksRemaining, maxHitstop);
  }

  // Compact inactive projectiles deterministically
  world.projectiles = world.projectiles.filter((p) => p.active);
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
