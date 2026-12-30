import manifestJson from '../../data/sprites-manifest.json';
import type { SpritesManifest } from '../../types/manifest';
import {
  buildDynamicArenaHudSummary,
  stepDynamicArenaSystem,
} from '../arena/DynamicArenaSystem';
import {
  bufferCombatInputs,
  resolveCombatHitsAndBlastZones,
  stepPrePhysicsCombatStates,
  syncPlayerActionAndSpriteStates,
} from '../combat/CombatSystem';
import { isPlayerInvulnerable } from '../combat/HurtboxSystem';
import { getPassiveDefinition, stepPassivesTick } from '../combat/PassiveSystem';
import {
  countActiveProjectilesForPlayer,
  stepProjectiles,
} from '../combat/ProjectileSystem';
import {
  bufferSpecialInputs,
  resolveMeleeSpecialHits,
  stepPrePhysicsSpecialStates,
} from '../combat/SpecialSystem';
import { INPUT_BUFFER_CONFIG } from '../config/CombatConfig';
import { createEmptyInputFrame } from '../input/InputManager';
import { stepPhysicsSystem } from '../physics/PhysicsSystem';
import {
  FIXED_DT,
  type CpuDifficulty,
  type MatchHudSnapshot,
  type PlayerHudSnapshot,
  type PlayerInputFrame,
  type PlayerRuntime,
} from '../types';
import type { World } from './World';

const manifest = manifestJson as SpritesManifest;
const portraitMap = new Map<string, string>(
  manifest.fighters.map((entry) => [entry.id, entry.portrait])
);

const EMPTY_INPUT = createEmptyInputFrame();

/**
 * Executes a single authoritative 60 Hz simulation tick on `World` (2 to 6 fighters).
 * Purely deterministic: depends solely on current `World` state and the
 * `PlayerInputFrame` snapshots for this tick.
 */
export function stepWorldTick(
  world: World,
  inputs: readonly PlayerInputFrame[],
  fixedDt: number = FIXED_DT
): void {
  if (world.phase !== 'fighting') {
    return;
  }

  world.tick += 1;

  // Global Hitstop (8f on heavy lethal KO blows) freezes entire world while preserving inputs
  if (world.hitstopTicksRemaining > 0) {
    captureHitstopInputPresses(world, inputs);
    world.hitstopTicksRemaining -= 1;
    return;
  }

  bufferCombatInputs(world, inputs);
  bufferSpecialInputs(world, inputs);
  stepPassivesTick(world, inputs);
  stepPrePhysicsSpecialStates(world, inputs);
  stepPrePhysicsCombatStates(world, inputs);
  stepPhysicsSystem(world, inputs, fixedDt);
  stepProjectiles(world, fixedDt);
  stepDynamicArenaSystem(world, fixedDt, inputs);
  resolveMeleeSpecialHits(world);
  resolveCombatHitsAndBlastZones(world);
}

function captureHitstopInputPresses(
  world: World,
  inputs: readonly PlayerInputFrame[]
): void {
  const windowTicks = INPUT_BUFFER_CONFIG.BUFFER_WINDOW_TICKS;
  for (let i = 0; i < world.players.length; i++) {
    const player = world.players[i]!;
    const input = inputs[i] ?? EMPTY_INPUT;
    if (input.jumpPressed) {
      player.buffer.jumpTicks = windowTicks;
    }
    if (input.heavyAttackPressed) {
      player.buffer.attackKind = 'heavy';
      player.buffer.attackTicks = windowTicks;
    } else if (input.quickAttackPressed) {
      player.buffer.attackKind = 'quick';
      player.buffer.attackTicks = windowTicks;
    }
    if (input.specialPressed) {
      player.buffer.specialTicks = windowTicks;
    }
    if (input.dodgePressed) {
      player.buffer.dodgeTicks = windowTicks;
    }
  }
}

export function buildMatchHudSnapshot(
  world: World,
  debugEnabled: boolean,
  fps: number,
  cpuDifficulty: CpuDifficulty = 'off'
): MatchHudSnapshot {
  syncPlayerActionAndSpriteStates(world);
  return {
    tick: world.tick,
    phase: world.phase,
    outcome: world.outcome,
    winnerId: world.winnerId,
    winnerTeam: world.winnerTeam,
    friendlyFire: world.friendlyFire,
    arenaId: world.arena.id,
    arenaName: world.arena.name,
    debugEnabled,
    fps,
    cpuDifficulty,
    dynamicArenas: world.dynamicArena.enabled,
    dynamicArena: buildDynamicArenaHudSummary(world),
    players: world.players.map((p) =>
      buildPlayerHudSnapshot(
        world,
        p,
        p.controlType === 'cpu' || (world.players.length === 2 && p.id === 2 && cpuDifficulty !== 'off')
      )
    ),
  };
}

function buildPlayerHudSnapshot(
  world: World,
  player: PlayerRuntime,
  isCpu: boolean
): PlayerHudSnapshot {
  return {
    id: player.id,
    slotId: player.slotId,
    team: player.team,
    controlType: isCpu ? 'cpu' : player.controlType,
    eliminated: player.eliminated,
    kos: player.stats.kos,
    damageDealt: Math.round(player.stats.damageDealt),
    characterId: player.characterId,
    displayName: player.displayName,
    portraitUrl:
      portraitMap.get(player.characterId) ?? `/assets/portraits/${player.characterId}.png`,
    damage: Math.round(player.combat.damage),
    stocks: player.combat.stocks,
    maxStocks: world.maxStocks,
    currentAction: player.currentAction,
    invulnerable: isPlayerInvulnerable(player),
    specialName: player.profile.special.name,
    specialCooldownTicks: player.combat.specialCooldownTicks,
    specialMaxCooldownTicks: player.profile.special.cooldownTicks,
    activeProjectiles: countActiveProjectilesForPlayer(world, player.id),
    maxProjectiles: player.profile.special.projectile?.maxActivePerPlayer ?? 0,
    isCpu,
    passiveName: getPassiveDefinition(player.characterId).name,
    passiveStacks: player.combat.passiveStacks,
  };
}
