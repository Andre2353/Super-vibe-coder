import type { ArenaDefinition } from '../../engine/types';
import { BASTILHA_FLUTUANTE } from './bastilhaFlutuante';
import { FORJA_VULCANICA } from './forjaVulcanica';
import { PONTE_DO_ABISMO } from './ponteDoAbismo';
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
};

export const ARENAS: readonly ArenaDefinition[] = [
  BASTILHA_FLUTUANTE,
  PONTE_DO_ABISMO,
  SANTUARIO_DAS_RUINAS,
  FORJA_VULCANICA,
];

export function getArenaById(id: string): ArenaDefinition {
  const found = ARENAS.find((arena) => arena.id === id);
  return found ?? BASTILHA_FLUTUANTE;
}
