import type { AABB, BlastZone, PlayerRuntime, Vector2 } from '../types';

export function intersectsAABB(a: AABB, b: AABB): boolean {
  return (
    a.x < b.x + b.width &&
    a.x + a.width > b.x &&
    a.y < b.y + b.height &&
    a.y + a.height > b.y
  );
}

/**
 * Swept anti-tunneling overlap check between a moving AABB (from startBox to endBox)
 * and a target AABB. Subdivides displacement into conservative substeps whenever
 * relative motion exceeds half of the smallest box dimension.
 */
export function sweptAABBIntersects(
  startBox: AABB,
  endBox: AABB,
  targetBox: AABB
): boolean {
  if (intersectsAABB(endBox, targetBox) || intersectsAABB(startBox, targetBox)) {
    return true;
  }

  // Broadphase union check first
  const minX = Math.min(startBox.x, endBox.x);
  const minY = Math.min(startBox.y, endBox.y);
  const maxRight = Math.max(startBox.x + startBox.width, endBox.x + endBox.width);
  const maxBottom = Math.max(startBox.y + startBox.height, endBox.y + endBox.height);

  const broadphase: AABB = {
    x: minX,
    y: minY,
    width: maxRight - minX,
    height: maxBottom - minY,
  };

  if (!intersectsAABB(broadphase, targetBox)) {
    return false;
  }

  const dx = endBox.x - startBox.x;
  const dy = endBox.y - startBox.y;
  const distance = Math.hypot(dx, dy);
  const minDim = Math.max(
    4,
    Math.min(startBox.width, startBox.height, targetBox.width, targetBox.height) * 0.45
  );
  const steps = Math.min(16, Math.max(2, Math.ceil(distance / minDim)));

  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const sample: AABB = {
      x: startBox.x + dx * t,
      y: startBox.y + dy * t,
      width: startBox.width,
      height: startBox.height,
    };
    if (intersectsAABB(sample, targetBox)) {
      return true;
    }
  }

  return false;
}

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
