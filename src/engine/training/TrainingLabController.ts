import type { CpuController } from '../ai/CpuController';
import { resolveFighterSpawnPoint } from '../core/TeamConfig';
import type { World } from '../core/World';
import {
  decodeInputMask,
  encodeInputMask,
  INPUT_BIT_DODGE,
  INPUT_BIT_LEFT,
  INPUT_BIT_RIGHT,
  INPUT_BIT_UP,
} from '../input/InputManager';
import type {
  FacingDirection,
  PlayerAction,
  PlayerInputFrame,
  PlayerRuntime,
  PlayerSlot,
  TeamId,
} from '../types';

export type TrainingDummyMode = 'stand' | 'recover' | 'ledge_tech' | 'evade';

export const TRAINING_DAMAGE_PRESETS = [0, 30, 60, 90, 120] as const;

export interface TrainingLabConfig {
  enabled: boolean;
  showHitboxes: boolean;
  dummyMode: TrainingDummyMode;
  dummyResetDamage: number;
  autoResetDummyDamage: boolean;
}

export interface FighterFrameReadout {
  slot: PlayerSlot;
  characterId: string;
  action: PlayerAction;
  stateTicks: number;
  damage: number;
  stocks: number;
  hitstunTicks: number;
  landingLagTicks: number;
  specialCooldownTicks: number;
  attackId: string | null;
  moveTick: number;
  startup: number;
  active: number;
  recovery: number;
  diX: number;
  diY: number;
}

export interface TrainingLabReadout {
  enabled: boolean;
  dummyMode: TrainingDummyMode;
  dummyResetDamage: number;
  p1: FighterFrameReadout | null;
  dummy: FighterFrameReadout | null;
}

const EVADE_THREAT_RADIUS = 130;
const OFFSTAGE_MARGIN_Y = 20;

export function createDefaultTrainingLabConfig(): TrainingLabConfig {
  return {
    enabled: false,
    showHitboxes: true,
    dummyMode: 'recover',
    dummyResetDamage: 0,
    autoResetDummyDamage: false,
  };
}

/**
 * Deterministically resets fighter positions, stocks, hitstun, cooldowns, and projectiles.
 * Sets P1 damage to 0% and non-P1 fighters (dummies) to `dummyResetDamage`.
 */
export function resetTrainingPositionsAndStocks(
  world: World,
  dummyResetDamage: number
): void {
  const safeDummyDamage = Math.max(0, Math.min(999, Math.round(dummyResetDamage)));
  const total = world.players.length;
  const teamCounters: Record<TeamId, number> = { blue: 0, red: 0 };

  world.hitstopTicksRemaining = 0;
  world.projectiles = [];
  world.hitRegistry.clear();
  world.phase = 'fighting';
  world.outcome = null;
  world.winnerId = null;
  world.winnerTeam = null;

  for (const player of world.players) {
    const indexInTeam = teamCounters[player.team];
    teamCounters[player.team] += 1;

    const spawn = resolveFighterSpawnPoint(world.arena, player.team, indexInTeam, total);
    const facing: FacingDirection = player.team === 'blue' ? 1 : -1;

    player.eliminated = false;
    player.lastHitById = null;
    player.lastHitByTicksRemaining = 0;
    player.lastHazardCause = null;
    player.physics.position.x = spawn.x;
    player.physics.position.y = spawn.y;
    player.physics.previousPosition.x = spawn.x;
    player.physics.previousPosition.y = spawn.y;
    player.physics.velocity.x = 0;
    player.physics.velocity.y = 0;
    player.physics.grounded = true;
    player.physics.groundedPlatformId =
      world.arena.platforms.find(
        (plat) =>
          spawn.x >= plat.x &&
          spawn.x <= plat.x + plat.width &&
          Math.abs(spawn.y - plat.y) <= 2
      )?.id ?? null;
    player.physics.facing = facing;
    player.physics.jumpsRemaining = player.profile.maxJumps;
    player.physics.dropThroughTicks = 0;
    player.physics.fastFalling = false;
    player.physics.initialDashTicks = 0;
    player.physics.dashPivotTicks = 0;
    player.physics.wallSliding = false;
    player.physics.wallNormalX = 0;
    player.physics.wallJumpLockoutTicks = 0;
    player.physics.grabbedLedgeId = null;
    player.physics.ledgeRegrabCount = 0;
    player.physics.ledgeReleaseCooldownTicks = 0;
    player.physics.ledgeTrumpStunTicks = 0;

    player.combat.damage = player.id === 1 ? 0 : safeDummyDamage;
    player.combat.stocks = world.maxStocks;
    player.combat.hitstopTicks = 0;
    player.combat.hitstunTicks = 0;
    player.combat.totalHitstunTicks = 0;
    player.combat.diWindowTicks = 0;
    player.combat.invulnerabilityTicks = 0;
    player.combat.dodgeTicksRemaining = 0;
    player.combat.dodgeCooldownTicks = 0;
    player.combat.activeAttack = null;
    player.combat.activeSpecial = null;
    player.combat.specialCooldownTicks = 0;
    player.combat.reflectActiveTicks = 0;
    player.combat.castFlashTicks = 0;
    player.combat.lastLaunchVector.x = 0;
    player.combat.lastLaunchVector.y = 0;
    player.combat.respawnPlatformTicks = 0;
    player.combat.respawnCenter.x = spawn.x;
    player.combat.respawnCenter.y = spawn.y;
    player.combat.hurtFlashTicks = 0;
    player.combat.landSquashTicks = 0;
    player.combat.landingLagTicks = 0;
    player.combat.passiveStacks = 0;
    player.combat.passiveTimerTicks = 0;
    player.combat.passiveCooldownTicks = 0;
    player.combat.passiveAnchorX = spawn.x;
    player.combat.passiveAnchorY = spawn.y;

    player.buffer.jumpTicks = 0;
    player.buffer.attackKind = null;
    player.buffer.attackTicks = 0;
    player.buffer.specialTicks = 0;
    player.buffer.dodgeTicks = 0;

    player.currentAction = 'idle';
    player.animationState = 'idle';
    player.stateTicks = 0;
  }
}

function isDummyOffstage(world: World, dummy: PlayerRuntime): boolean {
  const mainSolid = world.arena.platforms.find((p) => p.kind === 'solid') ?? world.arena.platforms[0];
  if (!mainSolid) {
    return false;
  }
  const x = dummy.physics.position.x;
  const y = dummy.physics.position.y;
  const outsideX = x < mainSolid.x || x > mainSolid.x + mainSolid.width;
  const belowSurface = y > mainSolid.y + OFFSTAGE_MARGIN_Y;
  return dummy.physics.grabbedLedgeId !== null || outsideX || belowSurface;
}

function findArenaCenterX(world: World): number {
  const mainSolid = world.arena.platforms.find((p) => p.kind === 'solid') ?? world.arena.platforms[0];
  if (!mainSolid) {
    return (world.arena.cameraBounds.left + world.arena.cameraBounds.right) * 0.5;
  }
  return mainSolid.x + mainSolid.width * 0.5;
}

/**
 * Computes deterministic Training Lab dummy input according to the selected mode.
 */
export function computeTrainingDummyInput(
  world: World,
  dummy: PlayerRuntime,
  config: TrainingLabConfig,
  cpu: CpuController,
  previousMask: number
): { frame: PlayerInputFrame; nextMask: number } {
  const centerX = findArenaCenterX(world);
  const towardCenterBit = dummy.physics.position.x < centerX ? INPUT_BIT_RIGHT : INPUT_BIT_LEFT;
  const offstage = isDummyOffstage(world, dummy);

  if (config.dummyMode === 'stand') {
    return { frame: decodeInputMask(0, previousMask), nextMask: 0 };
  }

  if (config.dummyMode === 'recover') {
    if (offstage) {
      const frame = cpu.computeInputFrame(world, dummy.id, 'hard');
      const nextMask = encodeInputMask(frame) & 0xff;
      return { frame, nextMask };
    }
    return { frame: decodeInputMask(0, previousMask), nextMask: 0 };
  }

  if (config.dummyMode === 'ledge_tech') {
    if (dummy.physics.grabbedLedgeId !== null) {
      const nextMask = (world.tick % 2 === 0 ? INPUT_BIT_UP : 0) | towardCenterBit;
      return { frame: decodeInputMask(nextMask, previousMask), nextMask };
    }
    if (dummy.combat.hitstunTicks > 0) {
      const nextMask = towardCenterBit | INPUT_BIT_UP;
      return { frame: decodeInputMask(nextMask, previousMask), nextMask };
    }
    if (offstage) {
      const frame = cpu.computeInputFrame(world, dummy.id, 'hard');
      const nextMask = encodeInputMask(frame) & 0xff;
      return { frame, nextMask };
    }
    return { frame: decodeInputMask(0, previousMask), nextMask: 0 };
  }

  // evade mode
  const nearestThreat = world.players.find((other) => {
    if (other.id === dummy.id || other.eliminated || other.currentAction === 'ko') {
      return false;
    }
    const threatening = other.combat.activeAttack !== null || other.combat.activeSpecial !== null;
    if (!threatening) {
      return false;
    }
    const dist = Math.hypot(
      other.physics.position.x - dummy.physics.position.x,
      other.physics.position.y - dummy.physics.position.y
    );
    return dist <= EVADE_THREAT_RADIUS;
  });

  if (nearestThreat && dummy.combat.dodgeCooldownTicks === 0 && dummy.combat.hitstunTicks === 0) {
    const awayBit =
      nearestThreat.physics.position.x < dummy.physics.position.x ? INPUT_BIT_RIGHT : INPUT_BIT_LEFT;
    const nextMask = INPUT_BIT_DODGE | awayBit;
    return { frame: decodeInputMask(nextMask, previousMask), nextMask };
  }

  if (offstage) {
    const frame = cpu.computeInputFrame(world, dummy.id, 'hard');
    const nextMask = encodeInputMask(frame) & 0xff;
    return { frame, nextMask };
  }

  return { frame: decodeInputMask(0, previousMask), nextMask: 0 };
}

function deriveDiVector(player: PlayerRuntime, inputMask: number): { diX: number; diY: number } {
  const inputX =
    ((inputMask & INPUT_BIT_RIGHT) !== 0 ? 1 : 0) -
    ((inputMask & INPUT_BIT_LEFT) !== 0 ? 1 : 0);
  const inputY =
    ((inputMask & 0x08) !== 0 ? 1 : 0) - ((inputMask & INPUT_BIT_UP) !== 0 ? 1 : 0);

  if (player.combat.hitstunTicks > 0 && (inputX !== 0 || inputY !== 0)) {
    const len = Math.hypot(inputX, inputY);
    return {
      diX: Number((inputX / len).toFixed(2)),
      diY: Number((inputY / len).toFixed(2)),
    };
  }

  const launch = player.combat.lastLaunchVector;
  const launchLen = Math.hypot(launch.x, launch.y);
  if (player.combat.hitstunTicks > 0 && launchLen > 0.001) {
    return {
      diX: Number((launch.x / launchLen).toFixed(2)),
      diY: Number((launch.y / launchLen).toFixed(2)),
    };
  }

  return { diX: inputX, diY: inputY };
}

function buildFighterReadout(player: PlayerRuntime, inputMask: number): FighterFrameReadout {
  let attackId: string | null = null;
  let moveTick = 0;
  let startup = 0;
  let active = 0;
  let recovery = 0;

  if (player.combat.activeAttack) {
    const def = player.profile.attacks[player.combat.activeAttack.attackId];
    attackId = def.id;
    moveTick = player.combat.activeAttack.tickInMove;
    startup = def.startupTicks;
    active = def.activeTicks;
    recovery = def.recoveryTicks;
  } else if (player.combat.activeSpecial) {
    const spec = player.profile.special;
    attackId = spec.id;
    moveTick = player.combat.activeSpecial.tickInMove;
    startup = spec.startupTicks;
    active = spec.activeTicks;
    recovery = spec.recoveryTicks;
  }

  const { diX, diY } = deriveDiVector(player, inputMask);

  return {
    slot: player.id,
    characterId: player.characterId,
    action: player.currentAction,
    stateTicks: player.stateTicks,
    damage: Math.round(player.combat.damage),
    stocks: player.combat.stocks,
    hitstunTicks: player.combat.hitstunTicks,
    landingLagTicks: player.combat.landingLagTicks,
    specialCooldownTicks: player.combat.specialCooldownTicks,
    attackId,
    moveTick,
    startup,
    active,
    recovery,
    diX,
    diY,
  };
}

export function buildTrainingFrameReadout(
  world: World,
  config: TrainingLabConfig,
  p1InputMask: number,
  dummyInputMask: number
): TrainingLabReadout {
  const p1 = world.players.find((p) => p.id === 1) ?? null;
  const dummy = world.players.find((p) => p.id !== 1) ?? null;

  return {
    enabled: config.enabled,
    dummyMode: config.dummyMode,
    dummyResetDamage: config.dummyResetDamage,
    p1: p1 ? buildFighterReadout(p1, p1InputMask) : null,
    dummy: dummy ? buildFighterReadout(dummy, dummyInputMask) : null,
  };
}
