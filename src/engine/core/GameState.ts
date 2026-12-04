import manifestJson from '../../data/sprites-manifest.json';
import type { SpritesManifest } from '../../types/manifest';
import {
  bufferCombatInputs,
  resolveCombatHitsAndBlastZones,
  stepPrePhysicsCombatStates,
  syncPlayerActionAndSpriteStates,
} from '../combat/CombatSystem';
import { isPlayerInvulnerable } from '../combat/HurtboxSystem';
import { stepPhysicsSystem } from '../physics/PhysicsSystem';
import {
  FIXED_DT,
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

/**
 * Executes a single authoritative 60 Hz simulation tick on `World`.
 * Purely deterministic: depends solely on current `World` state and the
 * two `PlayerInputFrame` snapshots for this tick.
 */
export function stepWorldTick(
  world: World,
  inputs: readonly [PlayerInputFrame, PlayerInputFrame],
  fixedDt: number = FIXED_DT
): void {
  if (world.phase !== 'fighting') {
    return;
  }

  world.tick += 1;

  // Hitstop freezes combat/physics timers & positions while preserving newly pressed inputs
  if (world.hitstopTicksRemaining > 0) {
    captureHitstopInputPresses(world, inputs);
    world.hitstopTicksRemaining -= 1;
    return;
  }

  bufferCombatInputs(world, inputs);
  stepPrePhysicsCombatStates(world, inputs);
  stepPhysicsSystem(world, inputs, fixedDt);
  resolveCombatHitsAndBlastZones(world);
}

function captureHitstopInputPresses(
  world: World,
  inputs: readonly [PlayerInputFrame, PlayerInputFrame]
): void {
  for (let i = 0; i < world.players.length; i++) {
    const player = world.players[i]!;
    const input = inputs[i]!;
    if (input.jumpPressed) {
      player.buffer.jumpTicks = 5;
    }
    if (input.heavyAttackPressed) {
      player.buffer.attackKind = 'heavy';
      player.buffer.attackTicks = 5;
    } else if (input.quickAttackPressed) {
      player.buffer.attackKind = 'quick';
      player.buffer.attackTicks = 5;
    }
    if (input.dodgePressed) {
      player.buffer.dodgeTicks = 5;
    }
  }
}

export function buildMatchHudSnapshot(
  world: World,
  debugEnabled: boolean,
  fps: number
): MatchHudSnapshot {
  syncPlayerActionAndSpriteStates(world);
  return {
    tick: world.tick,
    phase: world.phase,
    outcome: world.outcome,
    winnerId: world.winnerId,
    arenaId: world.arena.id,
    arenaName: world.arena.name,
    debugEnabled,
    fps,
    players: [
      buildPlayerHudSnapshot(world.players[0], world.maxStocks),
      buildPlayerHudSnapshot(world.players[1], world.maxStocks),
    ],
  };
}

function buildPlayerHudSnapshot(
  player: PlayerRuntime,
  maxStocks: number
): PlayerHudSnapshot {
  return {
    id: player.id,
    characterId: player.characterId,
    displayName: player.displayName,
    portraitUrl:
      portraitMap.get(player.characterId) ?? `/assets/portraits/${player.characterId}.png`,
    damage: Math.round(player.combat.damage),
    stocks: player.combat.stocks,
    maxStocks,
    currentAction: player.currentAction,
    invulnerable: isPlayerInvulnerable(player),
  };
}
