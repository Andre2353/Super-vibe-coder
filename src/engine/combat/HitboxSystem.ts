import type {
  AABB,
  AttackDefinition,
  FacingDirection,
  PlayerRuntime,
  Vector2,
} from '../types';

export interface ActiveHitboxSnapshot {
  instanceId: number;
  attack: AttackDefinition;
  attackerId: PlayerRuntime['id'];
  facing: FacingDirection;
  current: AABB;
  previous: AABB;
}

export function isAttackHitboxActive(
  attack: AttackDefinition,
  tickInMove: number
): boolean {
  return (
    tickInMove >= attack.startupTicks &&
    tickInMove < attack.startupTicks + attack.activeTicks
  );
}

export function getAttackTotalTicks(attack: AttackDefinition): number {
  return attack.startupTicks + attack.activeTicks + attack.recoveryTicks;
}

export function computeHitboxRectAt(
  origin: Vector2,
  facing: FacingDirection,
  attack: AttackDefinition
): AABB {
  const centerX = origin.x + attack.hitboxOffset.x * facing;
  const centerY = origin.y + attack.hitboxOffset.y;
  return {
    x: centerX - attack.hitboxSize.width * 0.5,
    y: centerY - attack.hitboxSize.height * 0.5,
    width: attack.hitboxSize.width,
    height: attack.hitboxSize.height,
  };
}

export function evaluatePlayerActiveHitbox(
  player: PlayerRuntime
): ActiveHitboxSnapshot | null {
  const active = player.combat.activeAttack;
  if (!active) {
    return null;
  }

  const attack = player.profile.attacks[active.attackId];
  if (!isAttackHitboxActive(attack, active.tickInMove)) {
    return null;
  }

  return {
    instanceId: active.instanceId,
    attack,
    attackerId: player.id,
    facing: active.facing,
    current: computeHitboxRectAt(player.physics.position, active.facing, attack),
    previous: computeHitboxRectAt(player.physics.previousPosition, active.facing, attack),
  };
}
