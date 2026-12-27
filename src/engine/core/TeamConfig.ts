import { DEFAULT_P1_ID, DEFAULT_P2_ID } from '../../data/roster';
import type {
  ArenaDefinition,
  CpuDifficulty,
  FighterSlotConfig,
  MatchPreset,
  PlayerRuntime,
  TeamId,
  Vector2,
} from '../types';

export const MAX_FIGHTERS = 6;
export const MIN_FIGHTERS = 2;

export function buildPresetFighterConfigs(
  preset: MatchPreset,
  p1Id: string = DEFAULT_P1_ID,
  p2Id: string = DEFAULT_P2_ID,
  p2CpuDifficulty: CpuDifficulty = 'off'
): FighterSlotConfig[] {
  const cpuLevel: Exclude<CpuDifficulty, 'off'> =
    p2CpuDifficulty === 'off' ? 'medium' : p2CpuDifficulty;

  if (preset === '1v1') {
    return [
      {
        slotId: 0,
        characterId: p1Id,
        team: 'blue',
        controlType: 'human',
        humanSlot: 1,
      },
      {
        slotId: 1,
        characterId: p2Id,
        team: 'red',
        controlType: p2CpuDifficulty === 'off' ? 'human' : 'cpu',
        humanSlot: p2CpuDifficulty === 'off' ? 2 : undefined,
        cpuDifficulty: p2CpuDifficulty === 'off' ? undefined : p2CpuDifficulty,
      },
    ];
  }

  if (preset === '2v2') {
    return [
      { slotId: 0, characterId: p1Id, team: 'blue', controlType: 'human', humanSlot: 1 },
      { slotId: 1, characterId: 'mago', team: 'blue', controlType: 'cpu', cpuDifficulty: cpuLevel },
      {
        slotId: 2,
        characterId: p2Id,
        team: 'red',
        controlType: p2CpuDifficulty === 'off' ? 'human' : 'cpu',
        humanSlot: p2CpuDifficulty === 'off' ? 2 : undefined,
        cpuDifficulty: p2CpuDifficulty === 'off' ? undefined : p2CpuDifficulty,
      },
      { slotId: 3, characterId: 'cavalheiro', team: 'red', controlType: 'cpu', cpuDifficulty: cpuLevel },
    ];
  }

  // 3v3 default team battle
  return [
    { slotId: 0, characterId: p1Id, team: 'blue', controlType: 'human', humanSlot: 1 },
    { slotId: 1, characterId: 'mago', team: 'blue', controlType: 'cpu', cpuDifficulty: cpuLevel },
    { slotId: 2, characterId: 'cronomante', team: 'blue', controlType: 'cpu', cpuDifficulty: cpuLevel },
    {
      slotId: 3,
      characterId: p2Id,
      team: 'red',
      controlType: p2CpuDifficulty === 'off' ? 'human' : 'cpu',
      humanSlot: p2CpuDifficulty === 'off' ? 2 : undefined,
      cpuDifficulty: p2CpuDifficulty === 'off' ? undefined : p2CpuDifficulty,
    },
    { slotId: 4, characterId: 'cavalheiro', team: 'red', controlType: 'cpu', cpuDifficulty: cpuLevel },
    { slotId: 5, characterId: 'samurai', team: 'red', controlType: 'cpu', cpuDifficulty: cpuLevel },
  ];
}

export function resolveFighterSpawnPoint(
  arena: ArenaDefinition,
  team: TeamId,
  indexInTeam: number,
  totalFighters: number
): Vector2 {
  if (totalFighters <= 2) {
    return team === 'blue' ? arena.spawnPoints[0] : arena.spawnPoints[1];
  }
  const pool = arena.teamSpawnPoints[team];
  return pool[indexInTeam % pool.length]!;
}

export function resolveFighterRespawnPoint(
  arena: ArenaDefinition,
  team: TeamId,
  indexInTeam: number,
  totalFighters: number
): Vector2 {
  if (totalFighters <= 2) {
    return team === 'blue' ? arena.respawnPoints[0] : arena.respawnPoints[1];
  }
  const pool = arena.teamRespawnPoints[team];
  return pool[indexInTeam % pool.length]!;
}

export function canTeamDamageTeam(
  attackerTeam: TeamId,
  targetTeam: TeamId,
  friendlyFire: boolean
): boolean {
  return friendlyFire || attackerTeam !== targetTeam;
}

export function findNearestLivingEnemy(
  players: readonly PlayerRuntime[],
  self: PlayerRuntime,
  friendlyFire: boolean
): PlayerRuntime | null {
  let best: PlayerRuntime | null = null;
  let bestDistSq = Number.POSITIVE_INFINITY;

  for (const candidate of players) {
    if (candidate.id === self.id || candidate.eliminated || candidate.currentAction === 'ko') {
      continue;
    }
    if (!canTeamDamageTeam(self.team, candidate.team, friendlyFire)) {
      continue;
    }
    const dx = candidate.physics.position.x - self.physics.position.x;
    const dy = candidate.physics.position.y - self.physics.position.y;
    const distSq = dx * dx + dy * dy;
    if (distSq < bestDistSq) {
      bestDistSq = distSq;
      best = candidate;
    }
  }
  return best;
}

export function computeTeamIndexMap(players: readonly PlayerRuntime[]): Map<number, number> {
  const counts: Record<TeamId, number> = { blue: 0, red: 0 };
  const map = new Map<number, number>();
  for (const p of players) {
    map.set(p.id, counts[p.team]);
    counts[p.team] += 1;
  }
  return map;
}
