import type {
  ArenaDefinition,
  LedgeAnchor,
  PlatformDefinition,
} from '../../engine/types';

/**
 * Minimum single-jump vertical apex across the 16-fighter roster:
 * Ogro (jumpVelocity = -750 u/s, gravity = 1820 u/s^2) -> v^2 / (2g) = 154.53 u.
 * First-tier semisolid platforms must sit <= 150 u above their supporting floor.
 */
export const MIN_ROSTER_SINGLE_JUMP_APEX = 154.5;

/**
 * Derives left/right ledge anchors automatically from the primary solid stage
 * if an arena does not override `ledges` explicitly.
 */
export function resolveArenaLedges(arena: ArenaDefinition): readonly LedgeAnchor[] {
  if (arena.ledges && arena.ledges.length > 0) {
    return arena.ledges;
  }

  const derived: LedgeAnchor[] = [];
  for (const plat of arena.platforms) {
    if (plat.kind !== 'solid') continue;
    derived.push(
      {
        id: `${plat.id}_ledge_left`,
        platformId: plat.id,
        position: { x: plat.x, y: plat.y },
        side: 'left',
      },
      {
        id: `${plat.id}_ledge_right`,
        platformId: plat.id,
        position: { x: plat.x + plat.width, y: plat.y },
        side: 'right',
      }
    );
  }
  return derived;
}

export interface ArenaValidationReport {
  readonly valid: boolean;
  readonly issues: readonly string[];
}

/**
 * Mathematically validates an arena's blast zones, camera bounds, 6-slot 3v3 spawns,
 * and semisolid platform vertical gaps against single-jump kinematics.
 */
export function validateArenaMetrics(arena: ArenaDefinition): ArenaValidationReport {
  const issues: string[] = [];
  const solids = arena.platforms.filter((p) => p.kind === 'solid');
  if (solids.length === 0) {
    issues.push(`${arena.id}: missing primary solid stage platform.`);
  }

  const mainFloorY = solids[0]?.y ?? 640;
  const semisolids = arena.platforms.filter((p) => p.kind === 'semisolid');

  for (const plat of semisolids) {
    const nearestLowerY = findNearestSupportingSurfaceY(plat, arena.platforms, mainFloorY);
    const verticalGap = nearestLowerY - plat.y;
    if (verticalGap <= 40 || verticalGap > MIN_ROSTER_SINGLE_JUMP_APEX) {
      issues.push(
        `${arena.id}/${plat.id}: vertical gap ${verticalGap}u outside single-jump window (40..${MIN_ROSTER_SINGLE_JUMP_APEX}u).`
      );
    }
  }

  if (
    arena.blastZones.left >= arena.cameraBounds.left ||
    arena.blastZones.right <= arena.cameraBounds.right ||
    arena.blastZones.top >= arena.cameraBounds.top ||
    arena.blastZones.bottom <= arena.cameraBounds.bottom
  ) {
    issues.push(`${arena.id}: blastZones must strictly enclose cameraBounds on all 4 axes.`);
  }

  const spawnSet = new Set<string>();
  for (const pt of [...arena.teamSpawnPoints.blue, ...arena.teamSpawnPoints.red]) {
    spawnSet.add(`${pt.x},${pt.y}`);
  }
  if (spawnSet.size !== 6) {
    issues.push(`${arena.id}: 3v3 teamSpawnPoints must provide 6 unique coordinates.`);
  }

  return { valid: issues.length === 0, issues };
}

function findNearestSupportingSurfaceY(
  target: PlatformDefinition,
  allPlatforms: readonly PlatformDefinition[],
  fallbackFloorY: number
): number {
  let closestBelowY = fallbackFloorY;
  for (const candidate of allPlatforms) {
    if (candidate.id === target.id) continue;
    if (candidate.y > target.y && candidate.y < closestBelowY) {
      closestBelowY = candidate.y;
    }
  }
  return closestBelowY;
}
