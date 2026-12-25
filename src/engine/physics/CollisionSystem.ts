import type { AABB, BlastZone, PlayerRuntime, Vector2 } from '../types';
import {
  intersectsAABB,
  sweptAABBIntersects,
  sweptAABBTimeOfImpact,
} from './SweptCollisionSolver';

export { intersectsAABB, sweptAABBIntersects, sweptAABBTimeOfImpact };

export function getPlayerHurtboxAt(
  position: Vector2,
  facing: -1 | 1,
  hurtbox: PlayerRuntime['profile']['hurtbox']
): AABB {
  return {
    x: position.x - hurtbox.width * 0.5 + hurtbox.offsetX * facing,
    y: position.y - hurtbox.height + hurtbox.offsetY,
    width: hurtbox.width,
    height: hurtbox.height,
  };
}

export function getPlayerHurtbox(player: PlayerRuntime): AABB {
  return getPlayerHurtboxAt(
    player.physics.position,
    player.physics.facing,
    player.profile.hurtbox
  );
}

export function getPlayerPreviousHurtbox(player: PlayerRuntime): AABB {
  return getPlayerHurtboxAt(
    player.physics.previousPosition,
    player.physics.facing,
    player.profile.hurtbox
  );
}

export function getPlayerCenter(player: PlayerRuntime): Vector2 {
  const box = getPlayerHurtbox(player);
  return {
    x: box.x + box.width * 0.5,
    y: box.y + box.height * 0.5,
  };
}

export function isOutsideBlastZone(position: Vector2, blastZone: BlastZone): boolean {
  return (
    position.x < blastZone.left ||
    position.x > blastZone.right ||
    position.y < blastZone.top ||
    position.y > blastZone.bottom
  );
}
