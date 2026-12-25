import { resolveArenaLedges } from '../../data/arenas/ArenaSchema';
import {
  COLLISION_CONFIG,
  LEDGE_CONFIG,
  LOCOMOTION_CONFIG,
  SIMULATION_CONFIG,
} from '../config/PhysicsConfig';
import type {
  AABB,
  ArenaDefinition,
  FacingDirection,
  LedgeAnchor,
  PlatformDefinition,
  PlayerRuntime,
  PlayerSlot,
  Vector2,
} from '../types';

export interface EnvironmentCollisionIntent {
  readonly horizontalAxis: -1 | 0 | 1;
  readonly holdingDown: boolean;
  readonly canGrabLedge: boolean;
}

export interface SweptEnvironmentOutcome {
  readonly landed: boolean;
  readonly impactSpeed: number;
  readonly platformId: string | null;
  readonly hitCeiling: boolean;
  readonly wallNormalX: -1 | 0 | 1;
  readonly snappedLedgeId: string | null;
  readonly trumpedPlayerId: PlayerSlot | null;
}

export function intersectsAABB(a: AABB, b: AABB): boolean {
  return (
    a.x < b.x + b.width &&
    a.x + a.width > b.x &&
    a.y < b.y + b.height &&
    a.y + a.height > b.y
  );
}

/**
 * Exact continuous Minkowski-expanded slab Time-of-Impact (TOI in [0, 1])
 * between a moving AABB (startBox -> endBox) and a static targetBox.
 * Eliminates high-velocity tunneling without discrete step limits.
 */
export function sweptAABBTimeOfImpact(
  startBox: AABB,
  endBox: AABB,
  targetBox: AABB
): number | null {
  if (intersectsAABB(startBox, targetBox)) {
    return 0;
  }

  const dx = endBox.x - startBox.x;
  const dy = endBox.y - startBox.y;

  const minX = targetBox.x - startBox.width;
  const maxX = targetBox.x + targetBox.width;
  const minY = targetBox.y - startBox.height;
  const maxY = targetBox.y + targetBox.height;

  let tEntry = 0;
  let tExit = 1;

  if (Math.abs(dx) <= SIMULATION_CONFIG.EPSILON) {
    if (startBox.x <= minX || startBox.x >= maxX) {
      return null;
    }
  } else {
    const invDx = 1 / dx;
    let tx1 = (minX - startBox.x) * invDx;
    let tx2 = (maxX - startBox.x) * invDx;
    if (tx1 > tx2) {
      const tmp = tx1;
      tx1 = tx2;
      tx2 = tmp;
    }
    tEntry = Math.max(tEntry, tx1);
    tExit = Math.min(tExit, tx2);
    if (tEntry >= tExit) {
      return null;
    }
  }

  if (Math.abs(dy) <= SIMULATION_CONFIG.EPSILON) {
    if (startBox.y <= minY || startBox.y >= maxY) {
      return null;
    }
  } else {
    const invDy = 1 / dy;
    let ty1 = (minY - startBox.y) * invDy;
    let ty2 = (maxY - startBox.y) * invDy;
    if (ty1 > ty2) {
      const tmp = ty1;
      ty1 = ty2;
      ty2 = tmp;
    }
    tEntry = Math.max(tEntry, ty1);
    tExit = Math.min(tExit, ty2);
    if (tEntry >= tExit) {
      return null;
    }
  }

  return tEntry >= 0 && tEntry <= 1 ? tEntry : null;
}

export function sweptAABBIntersects(
  startBox: AABB,
  endBox: AABB,
  targetBox: AABB
): boolean {
  return sweptAABBTimeOfImpact(startBox, endBox, targetBox) !== null || intersectsAABB(endBox, targetBox);
}

export function getRespawnPlatformForPlayer(
  player: PlayerRuntime
): PlatformDefinition | null {
  if (player.combat.respawnPlatformTicks <= 0) {
    return null;
  }
  return {
    id: `respawn_p${player.id}`,
    x: player.combat.respawnCenter.x - COLLISION_CONFIG.RESPAWN_PLATFORM_WIDTH * 0.5,
    y: player.combat.respawnCenter.y,
    width: COLLISION_CONFIG.RESPAWN_PLATFORM_WIDTH,
    height: COLLISION_CONFIG.RESPAWN_PLATFORM_HEIGHT,
    kind: 'semisolid',
  };
}

/**
 * Continuous 2D stage collision solver:
 * 1. Solid floors, ceilings, and lateral walls (with wall-slide speed clamping)
 * 2. One-way semisolid platforms (passable from below + active drop-through)
 * 3. Magnetic Ledge Snap + Brawlhalla/Ultimate-style Ledge Trump (zero passive blocking)
 */
export function solveFighterEnvironmentCollision(
  player: PlayerRuntime,
  arena: ArenaDefinition,
  intent: EnvironmentCollisionIntent,
  occupiedLedges: ReadonlyMap<string, PlayerSlot>
): SweptEnvironmentOutcome {
  const phys = player.physics;
  const halfFootWidth = player.profile.hurtbox.width * COLLISION_CONFIG.FOOT_HALF_WIDTH_RATIO;
  const hurtHeight = player.profile.hurtbox.height;

  const prevX = phys.previousPosition.x;
  const prevY = phys.previousPosition.y;
  let nextX = phys.position.x;
  let nextY = phys.position.y;

  // If actively hanging on a ledge, lock position to ledge anchor
  if (phys.grabbedLedgeId !== null) {
    const ledges = resolveArenaLedges(arena);
    const activeLedge = ledges.find((l) => l.id === phys.grabbedLedgeId);
    if (activeLedge) {
      snapFighterToLedgeAnchor(player, activeLedge);
      return {
        landed: false,
        impactSpeed: 0,
        platformId: null,
        hitCeiling: false,
        wallNormalX: 0,
        snappedLedgeId: null,
        trumpedPlayerId: null,
      };
    }
    phys.grabbedLedgeId = null;
  }

  const respawnPlatform = getRespawnPlatformForPlayer(player);
  const platforms: readonly PlatformDefinition[] = respawnPlatform
    ? [...arena.platforms, respawnPlatform]
    : arena.platforms;

  // 1. Horizontal Continuous Sweep against SOLID lateral walls
  let touchedWallNormalX: -1 | 0 | 1 = 0;
  for (const plat of platforms) {
    if (plat.kind !== 'solid') continue;
    const platBottom = plat.y + plat.height;
    const platRight = plat.x + plat.width;

    const bodyTop = nextY - hurtHeight + COLLISION_CONFIG.WALL_VERTICAL_INSET;
    const bodyBottom = nextY - COLLISION_CONFIG.WALL_VERTICAL_INSET;
    if (bodyBottom <= plat.y + COLLISION_CONFIG.WALL_VERTICAL_INSET || bodyTop >= platBottom - 2) {
      continue;
    }

    const prevRight = prevX + halfFootWidth;
    const nextRight = nextX + halfFootWidth;
    const prevLeft = prevX - halfFootWidth;
    const nextLeft = nextX - halfFootWidth;

    if (prevRight <= plat.x + 2 && nextRight > plat.x) {
      nextX = plat.x - halfFootWidth;
      phys.position.x = nextX;
      if (phys.velocity.x > 0) phys.velocity.x = 0;
      touchedWallNormalX = -1;
    } else if (prevLeft >= platRight - 2 && nextLeft < platRight) {
      nextX = platRight + halfFootWidth;
      phys.position.x = nextX;
      if (phys.velocity.x < 0) phys.velocity.x = 0;
      touchedWallNormalX = 1;
    }
  }

  // 2. Verify already-grounded support or edge walk-off (triggering Coyote Time)
  if (phys.grounded) {
    if (phys.velocity.y < 0) {
      phys.grounded = false;
      phys.groundedPlatformId = null;
    } else {
      const activePlat = platforms.find((p) => p.id === phys.groundedPlatformId);
      const stillOnTop =
        activePlat !== undefined &&
        !(activePlat.kind === 'semisolid' && phys.dropThroughTicks > 0) &&
        nextX + halfFootWidth > activePlat.x &&
        nextX - halfFootWidth < activePlat.x + activePlat.width &&
        Math.abs(nextY - activePlat.y) <= COLLISION_CONFIG.SURFACE_SNAP_EPSILON + 2;

      if (!stillOnTop) {
        phys.grounded = false;
        phys.groundedPlatformId = null;
        phys.coyoteTicks = LOCOMOTION_CONFIG.COYOTE_TIME_TICKS;
        phys.jumpsRemaining = Math.min(
          phys.jumpsRemaining,
          Math.max(0, player.profile.maxJumps - 1)
        );
      } else if (activePlat) {
        phys.position.y = activePlat.y;
        phys.velocity.y = 0;
        phys.coyoteTicks = LOCOMOTION_CONFIG.COYOTE_TIME_TICKS;
        phys.ledgeRegrabCount = 0;
        return {
          landed: false,
          impactSpeed: 0,
          platformId: activePlat.id,
          hitCeiling: false,
          wallNormalX: touchedWallNormalX,
          snappedLedgeId: null,
          trumpedPlayerId: null,
        };
      }
    }
  }

  // 3. Swept Downward Landing Test (Solid + One-Way Semisolid)
  let earliestLandingT = Number.POSITIVE_INFINITY;
  let landingPlatform: PlatformDefinition | null = null;
  const impactSpeedBeforeSolve = phys.velocity.y;

  if (phys.velocity.y >= 0 && nextY >= prevY) {
    const dy = nextY - prevY;
    for (const plat of platforms) {
      if (plat.kind === 'semisolid' && phys.dropThroughTicks > 0) {
        continue;
      }

      const startedAbove = prevY <= plat.y + COLLISION_CONFIG.SURFACE_SNAP_EPSILON;
      const endedAtOrBelow = nextY >= plat.y;
      if (!startedAbove || !endedAtOrBelow) {
        continue;
      }

      const t =
        dy > SIMULATION_CONFIG.EPSILON
          ? Math.max(0, Math.min(1, (plat.y - prevY) / dy))
          : 0;
      const crossX = prevX + (nextX - prevX) * t;
      const overlapsHorizontally =
        crossX + halfFootWidth > plat.x &&
        crossX - halfFootWidth < plat.x + plat.width;

      if (overlapsHorizontally && t < earliestLandingT) {
        earliestLandingT = t;
        landingPlatform = plat;
      }
    }
  }

  if (landingPlatform !== null) {
    phys.position.y = landingPlatform.y;
    phys.velocity.y = 0;
    phys.grounded = true;
    phys.groundedPlatformId = landingPlatform.id;
    phys.fastFalling = false;
    phys.wallSliding = false;
    phys.wallNormalX = 0;
    phys.coyoteTicks = LOCOMOTION_CONFIG.COYOTE_TIME_TICKS;
    phys.jumpsRemaining = player.profile.maxJumps;
    phys.ledgeRegrabCount = 0;
    return {
      landed: true,
      impactSpeed: impactSpeedBeforeSolve,
      platformId: landingPlatform.id,
      hitCeiling: false,
      wallNormalX: 0,
      snappedLedgeId: null,
      trumpedPlayerId: null,
    };
  }

  // 4. Solid Ceiling Underside Resolution
  let hitCeiling = false;
  if (phys.velocity.y < 0) {
    const prevTop = prevY - hurtHeight;
    const nextTop = nextY - hurtHeight;
    for (const plat of platforms) {
      if (plat.kind !== 'solid') continue;
      const platBottom = plat.y + plat.height;
      const platRight = plat.x + plat.width;

      if (
        prevTop >= platBottom - COLLISION_CONFIG.SURFACE_SNAP_EPSILON &&
        nextTop < platBottom &&
        nextX + halfFootWidth > plat.x &&
        nextX - halfFootWidth < platRight
      ) {
        nextY = platBottom + hurtHeight;
        phys.position.y = nextY;
        phys.velocity.y = 0;
        hitCeiling = true;
      }
    }
  }

  // 5. Magnetic Ledge Snap + Ledge Trump (Decision 3)
  if (
    !phys.grounded &&
    intent.canGrabLedge &&
    !intent.holdingDown &&
    phys.ledgeReleaseCooldownTicks === 0 &&
    phys.ledgeTrumpStunTicks === 0 &&
    phys.velocity.y >= LEDGE_CONFIG.MAX_UPWARD_SNAP_VY
  ) {
    const ledges = resolveArenaLedges(arena);
    const grabbed = findMagneticLedgeCandidate(player, halfFootWidth, hurtHeight, ledges);
    if (grabbed !== null) {
      const priorOccupant = occupiedLedges.get(grabbed.id) ?? null;
      const trumpedPlayerId =
        priorOccupant !== null && priorOccupant !== player.id ? priorOccupant : null;

      phys.grabbedLedgeId = grabbed.id;
      phys.ledgeRegrabCount += 1;
      snapFighterToLedgeAnchor(player, grabbed);

      if (phys.ledgeRegrabCount <= LEDGE_CONFIG.MAX_SAFE_REGRABS) {
        const decayedIframes = Math.max(
          0,
          LEDGE_CONFIG.BASE_INVULNERABILITY_TICKS -
            (phys.ledgeRegrabCount - 1) * LEDGE_CONFIG.REGRAB_DECAY_TICKS
        );
        player.combat.invulnerabilityTicks = Math.max(
          player.combat.invulnerabilityTicks,
          decayedIframes
        );
      }

      return {
        landed: false,
        impactSpeed: 0,
        platformId: null,
        hitCeiling,
        wallNormalX: 0,
        snappedLedgeId: grabbed.id,
        trumpedPlayerId,
      };
    }
  }

  // 6. Wall-Slide Evaluation on wallJumpable solid faces
  phys.wallSliding = false;
  const wallNormal =
    touchedWallNormalX !== 0
      ? touchedWallNormalX
      : probeAdjacentJumpableWall(phys.position, halfFootWidth, hurtHeight, platforms);
  phys.wallNormalX = wallNormal;

  if (
    !phys.grounded &&
    phys.wallJumpLockoutTicks === 0 &&
    phys.velocity.y > COLLISION_CONFIG.WALL_SLIDE_MIN_DOWNWARD_VY &&
    wallNormal !== 0
  ) {
    const pressingIntoWall =
      (wallNormal === -1 && intent.horizontalAxis === 1) ||
      (wallNormal === 1 && intent.horizontalAxis === -1);

    if (pressingIntoWall) {
      phys.wallSliding = true;
      phys.coyoteTicks = 0;
      phys.fastFalling = false;
      if (phys.velocity.y > COLLISION_CONFIG.WALL_SLIDE_MAX_FALL_SPEED) {
        phys.velocity.y = COLLISION_CONFIG.WALL_SLIDE_MAX_FALL_SPEED;
      }
    }
  }

  return {
    landed: false,
    impactSpeed: 0,
    platformId: null,
    hitCeiling,
    wallNormalX: phys.wallNormalX,
    snappedLedgeId: null,
    trumpedPlayerId: null,
  };
}

export function probeAdjacentJumpableWall(
  position: Vector2,
  halfFootWidth: number,
  hurtHeight: number,
  platforms: readonly PlatformDefinition[]
): -1 | 0 | 1 {
  const gap = COLLISION_CONFIG.WALL_CONTACT_MAX_GAP;
  const inset = COLLISION_CONFIG.WALL_VERTICAL_INSET;
  const top = position.y - hurtHeight + inset;
  const bottom = position.y - inset;

  for (const plat of platforms) {
    if (plat.kind !== 'solid' || plat.wallJumpable === false) continue;
    if (bottom <= plat.y + inset || top >= plat.y + plat.height - inset) continue;

    if (Math.abs(position.x + halfFootWidth - plat.x) <= gap) {
      return -1;
    }
    if (Math.abs(position.x - halfFootWidth - (plat.x + plat.width)) <= gap) {
      return 1;
    }
  }
  return 0;
}

function findMagneticLedgeCandidate(
  player: PlayerRuntime,
  halfFootWidth: number,
  hurtHeight: number,
  ledges: readonly LedgeAnchor[]
): LedgeAnchor | null {
  const pos = player.physics.position;
  const handY = pos.y - hurtHeight * LEDGE_CONFIG.HAND_HEIGHT_RATIO;

  for (const ledge of ledges) {
    const outsideLeft =
      ledge.side === 'left' && pos.x <= ledge.position.x + LEDGE_CONFIG.LIP_OUTSIDE_TOLERANCE;
    const outsideRight =
      ledge.side === 'right' && pos.x >= ledge.position.x - LEDGE_CONFIG.LIP_OUTSIDE_TOLERANCE;
    if (!outsideLeft && !outsideRight) {
      continue;
    }

    const requiredFacing: FacingDirection = ledge.side === 'left' ? 1 : -1;
    if (player.physics.facing !== requiredFacing) {
      continue;
    }

    const dx = Math.abs(pos.x - ledge.position.x);
    const dy = handY - ledge.position.y;
    const withinSnapBox =
      dx <= halfFootWidth + LEDGE_CONFIG.SNAP_BOX_HALF_WIDTH &&
      dy >= -LEDGE_CONFIG.SNAP_BOX_TOP_OFFSET &&
      dy <= LEDGE_CONFIG.SNAP_BOX_BOTTOM_OFFSET;

    if (withinSnapBox) {
      return ledge;
    }
  }
  return null;
}

export function snapFighterToLedgeAnchor(
  player: PlayerRuntime,
  ledge: LedgeAnchor
): void {
  const phys = player.physics;
  const outwardSign = ledge.side === 'left' ? -1 : 1;
  phys.position.x = ledge.position.x + outwardSign * LEDGE_CONFIG.HANG_OFFSET_X;
  phys.position.y = ledge.position.y + LEDGE_CONFIG.HANG_OFFSET_Y;
  phys.velocity.x = 0;
  phys.velocity.y = 0;
  phys.facing = ledge.side === 'left' ? 1 : -1;
  phys.grounded = false;
  phys.groundedPlatformId = null;
  phys.wallSliding = false;
  phys.wallNormalX = 0;
  phys.fastFalling = false;
  phys.coyoteTicks = 0;
  phys.jumpsRemaining = player.profile.maxJumps;
}

/**
 * Displaces a ledge occupant when another fighter grabs the same ledge (Ledge Trump).
 */
export function applyLedgeTrumpDisplacement(
  trumpedPlayer: PlayerRuntime,
  ledge: LedgeAnchor
): void {
  const phys = trumpedPlayer.physics;
  const outwardSign = ledge.side === 'left' ? -1 : 1;
  phys.grabbedLedgeId = null;
  phys.ledgeReleaseCooldownTicks = LEDGE_CONFIG.RELEASE_COOLDOWN_TICKS;
  phys.ledgeTrumpStunTicks = LEDGE_CONFIG.TRUMP_STUN_TICKS;
  phys.velocity.x = outwardSign * LEDGE_CONFIG.TRUMP_POP_VX;
  phys.velocity.y = LEDGE_CONFIG.TRUMP_POP_VY;
  phys.grounded = false;
  phys.groundedPlatformId = null;
  trumpedPlayer.combat.invulnerabilityTicks = 0;
}
