import type { SeededRng } from '../../engine/core/SeededRng';
import type { ArenaDefinition, ArenaSelectionId } from '../../engine/types';
import { BASTILHA_FLUTUANTE } from './bastilhaFlutuante';
import { CATEDRAL_DO_ECLIPSE } from './catedralDoEclipse';
import { FORJA_VULCANICA } from './forjaVulcanica';
import { PONTE_DO_ABISMO } from './ponteDoAbismo';
import { RELICARIO_DAS_MARES } from './relicarioDasMares';
import { SANTUARIO_DAS_RUINAS } from './santuarioDasRuinas';

export {
  MIN_ROSTER_SINGLE_JUMP_APEX,
  resolveArenaLedges,
  validateArenaMetrics,
  type ArenaValidationReport,
} from './ArenaSchema';

export {
  BASTILHA_FLUTUANTE,
  PONTE_DO_ABISMO,
  SANTUARIO_DAS_RUINAS,
  FORJA_VULCANICA,
  CATEDRAL_DO_ECLIPSE,
  RELICARIO_DAS_MARES,
};

export const ARENAS: readonly ArenaDefinition[] = [
  BASTILHA_FLUTUANTE,
  PONTE_DO_ABISMO,
  SANTUARIO_DAS_RUINAS,
  FORJA_VULCANICA,
  CATEDRAL_DO_ECLIPSE,
  RELICARIO_DAS_MARES,
];

export function getArenaById(id: string): ArenaDefinition {
  const found = ARENAS.find((arena) => arena.id === id);
  return found ?? BASTILHA_FLUTUANTE;
}

/**
 * Deterministically resolves `'random'` into one of the 6 canonical arenas
 * using `SeededRng` so Host, Guests, and replay tests always match.
 */
export function resolveArenaSelection(
  selection: ArenaSelectionId,
  rng: SeededRng
): ArenaDefinition {
  if (selection === 'random') {
    const idx = rng.nextInt(0, ARENAS.length - 1);
    return ARENAS[idx]!;
  }
  return getArenaById(selection);
}
