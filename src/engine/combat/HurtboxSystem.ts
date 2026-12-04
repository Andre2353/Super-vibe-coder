import { getPlayerHurtbox, getPlayerPreviousHurtbox } from '../physics/CollisionSystem';
import type { AABB, PlayerRuntime } from '../types';

export interface HurtboxSnapshot {
  current: AABB;
  previous: AABB;
  invulnerable: boolean;
}

export function isPlayerInvulnerable(player: PlayerRuntime): boolean {
  return player.combat.invulnerabilityTicks > 0 || player.currentAction === 'ko';
}

export function evaluatePlayerHurtbox(player: PlayerRuntime): HurtboxSnapshot {
  return {
    current: getPlayerHurtbox(player),
    previous: getPlayerPreviousHurtbox(player),
    invulnerable: isPlayerInvulnerable(player),
  };
}
