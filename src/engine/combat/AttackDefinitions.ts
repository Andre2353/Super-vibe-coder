import {
  buildFighterAttackSet,
  type AttackTuningModifiers,
} from '../../data/fighters/frameData';
import type { AttackDefinition, AttackKind } from '../types';

export type { AttackTuningModifiers };
export { buildFighterAttackSet };

/**
 * Compatibility adapter delegating to archetype-driven frame data tables.
 */
export function buildPrototypeAttackSet(
  mods: AttackTuningModifiers = {}
): Record<AttackKind, AttackDefinition> {
  return buildFighterAttackSet('balanced', 'default', mods);
}
