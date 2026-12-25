import { getArenaById } from '../../data/arenas';
import type { PlatformDefinition, PlayerRuntime, PlayerSlot } from '../types';
import {
  getRespawnPlatformForPlayer,
  solveFighterEnvironmentCollision,
} from './SweptCollisionSolver';

export { getRespawnPlatformForPlayer };

export interface PlatformCollisionResult {
  landed: boolean;
  impactSpeed: number;
  platformId: string | null;
}

const EMPTY_OCCUPIED_LEDGES: ReadonlyMap<string, PlayerSlot> = new Map();

/**
 * Compatibility adapter delegating platform collision checks to SweptCollisionSolver.
 */
export function resolvePlatformCollisions(
  player: PlayerRuntime,
  arenaPlatforms: readonly PlatformDefinition[]
): PlatformCollisionResult {
  const baseArena = getArenaById('bastilha_flutuante');
  const outcome = solveFighterEnvironmentCollision(
    player,
    { ...baseArena, platforms: [...arenaPlatforms], ledges: [] },
    { horizontalAxis: 0, holdingDown: false, canGrabLedge: false },
    EMPTY_OCCUPIED_LEDGES
  );
  return {
    landed: outcome.landed,
    impactSpeed: outcome.impactSpeed,
    platformId: outcome.platformId,
  };
}
