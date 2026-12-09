import type { PlatformDefinition, PlayerRuntime } from '../types';

const LANDING_SURFACE_EPSILON = 4;
const RESPAWN_PLATFORM_WIDTH = 110;
const RESPAWN_PLATFORM_HEIGHT = 12;

export interface PlatformCollisionResult {
  landed: boolean;
  impactSpeed: number;
  platformId: string | null;
}

export function getRespawnPlatformForPlayer(
  player: PlayerRuntime
): PlatformDefinition | null {
  if (player.combat.respawnPlatformTicks <= 0) {
    return null;
  }
  return {
    id: `respawn_p${player.id}`,
    x: player.combat.respawnCenter.x - RESPAWN_PLATFORM_WIDTH * 0.5,
    y: player.combat.respawnCenter.y,
    width: RESPAWN_PLATFORM_WIDTH,
    height: RESPAWN_PLATFORM_HEIGHT,
    kind: 'semisolid',
  };
}

function shouldIgnoreSemisolidPlatform(
  plat: PlatformDefinition,
  phys: PlayerRuntime['physics']
): boolean {
  // Solid ground can NEVER be dropped through under any circumstance
  if (plat.kind !== 'semisolid' || phys.dropThroughTicks <= 0) {
    return false;
  }
  if (phys.dropThroughPlatformId !== null) {
    return plat.id === phys.dropThroughPlatformId;
  }
  return true;
}

/**
 * Resolves solid and semisolid platform collisions using both previousPosition
 * and current position so high downward speeds cannot tunnel through thin platforms.
 */
export function resolvePlatformCollisions(
  player: PlayerRuntime,
  arenaPlatforms: readonly PlatformDefinition[]
): PlatformCollisionResult {
  const phys = player.physics;
  const halfFootWidth = player.profile.hurtbox.width * 0.42;
  const hurtHeight = player.profile.hurtbox.height;

  const prevX = phys.previousPosition.x;
  const prevY = phys.previousPosition.y;
  let nextX = phys.position.x;
  let nextY = phys.position.y;

  const respawnPlatform = getRespawnPlatformForPlayer(player);
  const platforms: PlatformDefinition[] = respawnPlatform
    ? [...arenaPlatforms, respawnPlatform]
    : [...arenaPlatforms];

  // Clear per-platform drop-through guard once feet pass completely below the dropped platform
  if (phys.dropThroughPlatformId !== null) {
    const droppedPlat = platforms.find((p) => p.id === phys.dropThroughPlatformId);
    if (!droppedPlat || prevY > droppedPlat.y + droppedPlat.height + 2) {
      phys.dropThroughPlatformId = null;
      phys.dropThroughTicks = 0;
    }
  }

  // 1. Verify if an already-grounded player walked off their platform or started rising
  if (phys.grounded) {
    if (phys.velocity.y < 0) {
      phys.grounded = false;
      phys.groundedPlatformId = null;
    } else {
      const activePlat = platforms.find((p) => p.id === phys.groundedPlatformId);
      const stillOnTop =
        activePlat !== undefined &&
        !shouldIgnoreSemisolidPlatform(activePlat, phys) &&
        nextX + halfFootWidth > activePlat.x &&
        nextX - halfFootWidth < activePlat.x + activePlat.width &&
        Math.abs(nextY - activePlat.y) <= LANDING_SURFACE_EPSILON + 2;

      if (!stillOnTop) {
        phys.grounded = false;
        phys.groundedPlatformId = null;
        // Walking/dropping off a platform preserves aerial jumps (maxJumps - 1)
        phys.jumpsRemaining = Math.min(
          phys.jumpsRemaining,
          Math.max(0, player.profile.maxJumps - 1)
        );
      } else if (activePlat) {
        phys.position.y = activePlat.y;
        phys.velocity.y = 0;
        return { landed: false, impactSpeed: 0, platformId: activePlat.id };
      }
    }
  }

  let earliestLandingT = Number.POSITIVE_INFINITY;
  let landingPlatform: PlatformDefinition | null = null;
  const impactSpeedBeforeSolve = phys.velocity.y;

  // 2. Swept downward landing test for both solid & semisolid platforms
  if (phys.velocity.y >= 0 && nextY >= prevY) {
    const dy = nextY - prevY;
    for (const plat of platforms) {
      if (shouldIgnoreSemisolidPlatform(plat, phys)) {
        continue;
      }

      const startedAbove = prevY <= plat.y + LANDING_SURFACE_EPSILON;
      const endedAtOrBelow = nextY >= plat.y;

      if (!startedAbove || !endedAtOrBelow) {
        continue;
      }

      const t = dy > 1e-6 ? Math.max(0, Math.min(1, (plat.y - prevY) / dy)) : 0;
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

  if (landingPlatform) {
    nextY = landingPlatform.y;
    phys.position.y = nextY;
    phys.velocity.y = 0;
    phys.grounded = true;
    phys.groundedPlatformId = landingPlatform.id;
    phys.fastFalling = false;
    phys.jumpsRemaining = player.profile.maxJumps;
    return {
      landed: true,
      impactSpeed: impactSpeedBeforeSolve,
      platformId: landingPlatform.id,
    };
  }

  // 3. Solid-only underside (ceiling) and lateral wall resolution
  for (const plat of platforms) {
    if (plat.kind !== 'solid') {
      continue;
    }

    const platBottom = plat.y + plat.height;
    const platRight = plat.x + plat.width;

    // Ceiling bump when rising into solid platform bottom
    const prevTop = prevY - hurtHeight;
    const nextTop = nextY - hurtHeight;
    if (
      phys.velocity.y < 0 &&
      prevTop >= platBottom - LANDING_SURFACE_EPSILON &&
      nextTop < platBottom &&
      nextX + halfFootWidth > plat.x &&
      nextX - halfFootWidth < platRight
    ) {
      nextY = platBottom + hurtHeight;
      phys.position.y = nextY;
      phys.velocity.y = 0;
    }

    // Lateral wall collision against solid platform body
    const bodyTop = nextY - hurtHeight + 4;
    const bodyBottom = nextY - 4;
    const overlapsVertically = bodyBottom > plat.y + 4 && bodyTop < platBottom - 2;
    if (!overlapsVertically) {
      continue;
    }

    const prevRight = prevX + halfFootWidth;
    const nextRight = nextX + halfFootWidth;
    const prevLeft = prevX - halfFootWidth;
    const nextLeft = nextX - halfFootWidth;

    if (prevRight <= plat.x + 2 && nextRight > plat.x) {
      nextX = plat.x - halfFootWidth;
      phys.position.x = nextX;
      if (phys.velocity.x > 0) {
        phys.velocity.x = 0;
      }
    } else if (prevLeft >= platRight - 2 && nextLeft < platRight) {
      nextX = platRight + halfFootWidth;
      phys.position.x = nextX;
      if (phys.velocity.x < 0) {
        phys.velocity.x = 0;
      }
    }
  }

  return { landed: false, impactSpeed: 0, platformId: null };
}
